/**
 * The one broadcast start path (EP-34-S7, S10), used by Send (user), by the scheduled run
 * (scheduler) and by the showcase send, in the caller's transaction. In order:
 *   1. the broadcast row is locked. A user starts a draft; the scheduler starts a scheduled one;
 *      anything else was already sent;
 *   2. WhatsApp quiet hours (EP-11, 21:00 to 09:00 Asia/Kolkata): a user send from 21:00 is
 *      refused; before 09:00 it is accepted and its jobs are due at 09:00 (whatsappSendAt). The
 *      scheduler is never refused: a run due at night is held by its jobs;
 *   3. the checks, all before anything is written: an audience, a message, an approved Meta
 *      template (the pieces variant when pieces are attached), every attached piece in stock (the
 *      first that is not is named, nothing is sent), and at least one opted-in customer, with the
 *      audience resolved again now (S2);
 *   4. one recipient row per reachable customer (queued); recipient and skipped counts; status
 *      'sending'; with pieces, a showcase row (pieces copied, audience group, sent now) and its
 *      link, whose token is derived and held so no audit entry can carry it. A showcase send
 *      (send-showcase.ts) passes the showcase it already built: that row is reused (audience group
 *      and sent time set), not copied;
 *   5. broadcast_sent, with no phone, no message text and no token;
 *   6. one `broadcast-send` job per batch of 50 recipients (broadcast-send-job.ts), due at
 *      whatsappSendAt. A job payload holds codes only; the job rebuilds the link per message.
 * Because every check comes before the first write, a refusal leaves the transaction clean.
 */
import {
  type Audience,
  BROADCAST_MESSAGES,
  DomainError,
  QUIET_HOURS,
  type RoleId,
  shopDate,
  shopDateTime,
  whatsappSendAt,
} from '@goldsmith/shared';
import type pg from 'pg';
import { type AuditActor, appendAudit, holdSecrets, SYSTEM_ACTORS } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import type { ShopContext } from '../db/shop-context.js';
import { scheduleJob } from '../jobs/job-store.js';
import { notApprovedSentence } from '../whatsapp/outbound.js';
import { resolveAudience } from './audience.js';
import { approvalsOf, attachedPieces, readBroadcastRow, templateById, variantName } from './broadcast-store.js';
import { issueShowcaseLink } from './showcase-link-token.js';

export const BROADCAST_SEND_JOB = 'broadcast-send';
export const BROADCAST_SEND_MAX_ATTEMPTS = 5;
/** Recipients per `broadcast-send` job, so provider rate limits are respected (S7). */
export const BROADCAST_BATCH_SIZE = 50;

export type BroadcastActor = { kind: 'user'; id: string; name: string; role: RoleId } | { kind: 'scheduler' };

/** What the showcase link needs: the key derived from SESSION_SECRET and the app address. */
export interface ShowcaseLinkConfig {
  key?: Buffer;
  appUrl: string;
}

export interface StartBroadcastInput {
  /** The broadcast code, e.g. BC-2026-0001. */
  broadcastId: string;
  actor: BroadcastActor;
  now: Date;
  link: ShowcaseLinkConfig;
  /** An existing showcase to send instead of making one from the broadcast's pieces (the showcase send). */
  showcase?: { id: string; code: string };
}

export interface StartedBroadcast {
  code: string;
  recipientCount: number;
  skippedCount: number;
  /** The showcase code (SC-<year>-NNNN) when pieces were attached. */
  showcaseCode: string | null;
}

export async function startBroadcast(client: pg.PoolClient, shop: ShopContext, input: StartBroadcastInput): Promise<StartedBroadcast> {
  const { actor, now } = input;
  const draft = await readBroadcastRow(client, shop, input.broadcastId, true);
  if (actor.kind === 'user') {
    if (draft.status === 'scheduled') throw new DomainError(BROADCAST_MESSAGES.scheduled);
    if (draft.status !== 'draft') throw new DomainError(BROADCAST_MESSAGES.alreadySent);
    if (now.getTime() >= shopDateTime(shopDate(now.getTime()), QUIET_HOURS.fromHour, 0)) throw new DomainError(BROADCAST_MESSAGES.quietHours);
  } else if (draft.status !== 'scheduled') {
    throw new DomainError(BROADCAST_MESSAGES.alreadySent);
  }
  if (draft.audience === null) throw new DomainError(BROADCAST_MESSAGES.pickAudience);
  const audience = draft.audience as Audience;
  if (draft.message === null || draft.message.trim() === '') throw new DomainError(BROADCAST_MESSAGES.writeMessage);
  const template = draft.template_id === null ? undefined : await templateById(client, shop, draft.template_id);
  const pieces = await attachedPieces(client, shop, draft.id);
  const variant = template ? variantName(template, pieces.length > 0) : null;
  if (variant === null) throw new DomainError(BROADCAST_MESSAGES.writeMessage);
  if ((await approvalsOf(client, shop, [variant])).get(variant) !== 'approved') throw new DomainError(notApprovedSentence(variant));
  const gone = pieces.find((p) => p.status !== 'in_stock');
  if (gone) throw new DomainError(BROADCAST_MESSAGES.notInStock(gone.tag_no));
  if (pieces.length > 0 && !input.link.key) throw new Error('Showcase links need SESSION_SECRET');
  const resolved = await resolveAudience(client, shop, audience);
  if (resolved.reachable.length === 0) throw new DomainError(BROADCAST_MESSAGES.nobodyOptedIn);

  // Every check has passed; from here the transaction writes.
  await client.query(
    `insert into broadcast_recipients (shop_id, broadcast_id, customer_id, send_status)
     select $1, $2, c, 'queued' from unnest($3::uuid[]) as c`,
    [shop.shopId, draft.id, resolved.reachable.map((c) => c.id)],
  );
  let showcaseId: string | null = null;
  let showcaseCode: string | null = null;
  if (pieces.length > 0 && input.link.key) {
    if (input.showcase) {
      showcaseId = input.showcase.id;
      showcaseCode = input.showcase.code;
      await client.query('update showcases set audience_group = $3, sent_at = $4 where shop_id = $1 and id = $2', [
        shop.shopId,
        showcaseId,
        audience,
        now,
      ]);
    } else {
      showcaseCode = await nextCode(client, shop, { table: 'showcases', prefix: `SC-${now.getUTCFullYear()}`, pad: 4 });
      const showcase = await client.query<{ id: string }>(
        `insert into showcases (shop_id, code, created_by_user_id, audience_group, sent_at) values ($1, $2, $3, $4, $5) returning id`,
        [shop.shopId, showcaseCode, actor.kind === 'user' ? actor.id : draft.created_by_user_id, audience, now],
      );
      showcaseId = showcase.rows[0].id;
      await client.query(
        `insert into showcase_pieces (shop_id, showcase_id, piece_id, position)
         select shop_id, $3, piece_id, position from broadcast_pieces where shop_id = $1 and broadcast_id = $2`,
        [shop.shopId, draft.id, showcaseId],
      );
    }
    const link = await issueShowcaseLink(client, shop, { showcaseId, key: input.link.key, appUrl: input.link.appUrl, now });
    holdSecrets(client, [link.token, link.url]);
  }
  const recipientCount = resolved.reachable.length;
  await client.query(
    `update broadcasts
        set status = 'sending', at = $3, recipient_count = $4, skipped_count = $5, showcase_id = $6, sent_by_name = $7
      where shop_id = $1 and id = $2`,
    [shop.shopId, draft.id, now, recipientCount, resolved.skipped, showcaseId, actor.kind === 'user' ? actor.name : SYSTEM_ACTORS.scheduler],
  );
  const auditActor: AuditActor = actor.kind === 'user' ? actor : { kind: 'system', name: SYSTEM_ACTORS.scheduler };
  await appendAudit(client, {
    shopId: shop.shopId,
    at: now,
    actor: auditActor,
    kind: 'broadcast_sent',
    entityType: 'broadcast',
    entityId: draft.code,
    summary: `Broadcast ${draft.code} sent to ${recipientCount} opted-in customers (${audience})`,
    after: {
      audience,
      recipientCount,
      skippedCount: resolved.skipped,
      pieceIds: pieces.map((p) => p.tag_no),
      templateId: template?.code ?? null,
    },
  });
  const batches = Math.ceil(recipientCount / BROADCAST_BATCH_SIZE);
  for (let batch = 0; batch < batches; batch++) {
    await scheduleJob(client, shop, {
      jobName: BROADCAST_SEND_JOB,
      runKey: `${draft.code}:${batch}`,
      dueAt: new Date(whatsappSendAt(now.getTime())),
      maxAttempts: BROADCAST_SEND_MAX_ATTEMPTS,
      now,
      payload: { broadcastId: draft.code, batch, requestedBy: actor.kind === 'user' ? actor.id : null },
    });
  }
  return { code: draft.code, recipientCount, skippedCount: resolved.skipped, showcaseCode };
}
