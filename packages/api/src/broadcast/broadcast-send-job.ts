/**
 * The provider calls of a broadcast (EP-34-S7, EP-39-S6): the delayed job 'broadcast-send', one
 * occurrence per batch of 50 recipients (run key `<BC code>:<n>`), scheduled by startBroadcast.
 * A batch is the n-th slice of the broadcast's recipient rows by row id, so the slices do not move
 * while it runs. For each row still queued or failed:
 *   - consent is read again from the ledger (consentAtSend): a customer who opted out after Send is
 *     skipped with the reason "opted out" and counted in skipped_count, so sent plus skipped equals
 *     the audience size;
 *   - the message goes through EP-12 sendTemplateMessage with the template's plain name, or its
 *     pieces name and the showcase link as a SECRET parameter (the stored message keeps only the
 *     showcase code); the link is rebuilt from the derived token, never read from a payload or
 *     column. The provider key is `broadcast:<BC code>:<CU code>`, so a retry sends nothing twice;
 *   - sent: the row is marked sent with the provider's message id, and the broadcast's sent_at set;
 *   - refused (template, no phone, consent): the row is skipped (consent) or failed with the
 *     sentence, there is no retry for it in this run, and the batch goes on;
 *   - a provider failure: the row is failed with the reason and the batch goes on. After the loop
 *     the job throws, so EP-10 retries the queued and failed rows with backoff; the last attempt
 *     leaves them failed.
 * Every row write is its own transaction, so a retry never loses what was already marked. When no
 * row is queued the broadcast becomes 'sent'. Without WhatsApp mode the rows are failed.
 * Logs hold codes and counts only.
 */
import { BROADCAST_MESSAGES, BROADCAST_SKIP_OPTED_OUT, wishFirstName } from '@goldsmith/shared';
import type pg from 'pg';
import { consentAtSend } from '../customers/consent-at-send.js';
import { withTransaction } from '../db/transaction.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import { type OutboundDeps, type SendResult, sendTemplateMessage, type TemplateParam } from '../whatsapp/outbound.js';
import { templateById } from './broadcast-store.js';
import { deriveShowcaseToken, showcaseLinkUrl } from './showcase-link-token.js';
import { BROADCAST_BATCH_SIZE, BROADCAST_SEND_JOB, BROADCAST_SEND_MAX_ATTEMPTS } from './start-broadcast.js';

type Queryable = pg.Pool | pg.PoolClient;

export interface BroadcastSendDeps {
  /** EP-12's outbound service; unset when WhatsApp is not in whatsapp mode. */
  outbound?: OutboundDeps;
  log?: (line: string) => void;
  /** The showcase link key (showcaseLinkKey of SESSION_SECRET). */
  linkKey?: Buffer;
  appUrl: string;
}

interface BroadcastJobRow {
  id: string;
  code: string;
  status: string;
  template_id: string | null;
  showcase_id: string | null;
  showcase_code: string | null;
  link_seq: number | null;
  created_by_user_id: string | null;
}

interface RecipientJobRow {
  id: string;
  send_status: string;
  customer_uuid: string;
  customer_code: string;
  customer_name: string;
}

/** Move a row that is still queued or failed to `skipped` with a reason; true when it moved (counted once). */
async function skipRow(client: Queryable, shopId: string, broadcastId: string, rowId: string, reason: string): Promise<boolean> {
  const moved = await client.query(
    `update broadcast_recipients set send_status = 'skipped', skip_reason = $4
      where shop_id = $1 and broadcast_id = $2 and id = $3 and send_status in ('queued', 'failed')`,
    [shopId, broadcastId, rowId, reason],
  );
  if (moved.rowCount !== 1) return false;
  await client.query('update broadcasts set skipped_count = coalesce(skipped_count, 0) + 1 where shop_id = $1 and id = $2', [shopId, broadcastId]);
  return true;
}

const failRow = (client: Queryable, shopId: string, broadcastId: string, rowId: string, reason: string) =>
  client.query(
    `update broadcast_recipients set send_status = 'failed', skip_reason = $4
      where shop_id = $1 and broadcast_id = $2 and id = $3 and send_status in ('queued', 'failed')`,
    [shopId, broadcastId, rowId, reason],
  );

/** The broadcast is 'sent' once no recipient row is queued (failed rows wait for a retry). */
const finishIfDone = (client: Queryable, shopId: string, broadcastId: string) =>
  client.query(
    `update broadcasts set status = 'sent'
      where shop_id = $1 and id = $2 and status = 'sending'
        and not exists (select 1 from broadcast_recipients r where r.shop_id = $1 and r.broadcast_id = $2 and r.send_status = 'queued')`,
    [shopId, broadcastId],
  );

export function broadcastSendJob(deps: BroadcastSendDeps): JobDefinition {
  const log = deps.log ?? ((line: string) => console.log(line));
  return {
    name: BROADCAST_SEND_JOB,
    label: 'broadcast send',
    schedule: { kind: 'delay' },
    maxAttempts: BROADCAST_SEND_MAX_ATTEMPTS,
    async handler(tx, ctx) {
      const code = typeof ctx.payload.broadcastId === 'string' ? ctx.payload.broadcastId : null;
      const batch = typeof ctx.payload.batch === 'number' ? ctx.payload.batch : null;
      if (code === null || batch === null) return;
      const requestedBy = typeof ctx.payload.requestedBy === 'string' ? ctx.payload.requestedBy : null;
      const shopId = ctx.shop.shopId;
      const found = await tx.client.query<BroadcastJobRow>(
        `select b.id, b.code, b.status, b.template_id, b.showcase_id, s.code as showcase_code, s.link_seq, b.created_by_user_id
           from broadcasts b left join showcases s on s.shop_id = b.shop_id and s.id = b.showcase_id
          where b.shop_id = $1 and b.code = $2`,
        [shopId, code],
      );
      const broadcast = found.rows[0];
      // A failed row of a broadcast already marked sent is still retried; a draft or scheduled one is not started here.
      if (broadcast?.status !== 'sending' && broadcast?.status !== 'sent') return;
      const { rows } = await tx.client.query<RecipientJobRow>(
        `select r.id, r.send_status, c.id as customer_uuid, c.code as customer_code, c.name as customer_name
           from broadcast_recipients r
           join customers c on c.shop_id = r.shop_id and c.id = r.customer_id
          where r.shop_id = $1 and r.broadcast_id = $2
          order by r.id
          offset $3 limit $4`,
        [shopId, broadcast.id, batch * BROADCAST_BATCH_SIZE, BROADCAST_BATCH_SIZE],
      );
      const todo = rows.filter((r) => r.send_status === 'queued' || r.send_status === 'failed');
      if (todo.length === 0) return;
      if (!deps.outbound) {
        for (const r of todo) await failRow(tx.client, shopId, broadcast.id, r.id, BROADCAST_MESSAGES.notConnected);
        await finishIfDone(tx.client, shopId, broadcast.id);
        log(`[broadcast] ${code} batch ${batch} not sent: WhatsApp is not connected`);
        return;
      }
      const outbound = deps.outbound;
      const template = broadcast.template_id === null ? undefined : await templateById(tx.client, ctx.shop, broadcast.template_id);
      const templateName = broadcast.showcase_id === null ? template?.provider_template_name : template?.provider_template_name_with_pieces;
      let link: string | null = null;
      if (broadcast.showcase_id !== null) {
        if (!deps.linkKey || broadcast.link_seq === null) throw new Error(`broadcast ${code} has no showcase link key`);
        link = showcaseLinkUrl(deps.appUrl, deriveShowcaseToken(deps.linkKey, broadcast.showcase_id, broadcast.link_seq));
      }
      const counts = { sent: 0, skipped: 0, failed: 0 };
      let providerFailed = false;
      for (const row of todo) {
        if (!templateName) {
          await withTransaction(outbound.pool, (client) => failRow(client, shopId, broadcast.id, row.id, BROADCAST_MESSAGES.writeMessage));
          counts.failed++;
          continue;
        }
        const consent = await consentAtSend(tx.client, ctx.shop, row.customer_code);
        if (!consent.allowed) {
          await withTransaction(outbound.pool, (client) => skipRow(client, shopId, broadcast.id, row.id, BROADCAST_SKIP_OPTED_OUT));
          counts.skipped++;
          continue;
        }
        const params: TemplateParam[] = [wishFirstName(row.customer_name)];
        if (link !== null && broadcast.showcase_code !== null) params.push({ secret: link, reference: broadcast.showcase_code });
        const result: SendResult = await sendTemplateMessage(outbound, ctx.shop, {
          templateName,
          recipient: { type: 'customer', id: row.customer_uuid },
          params,
          idempotencyKey: `broadcast:${code}:${row.customer_code}`,
          source: { kind: 'broadcast', id: code, requestedByUserId: requestedBy ?? broadcast.created_by_user_id ?? undefined },
          finalAttempt: ctx.attempt >= BROADCAST_SEND_MAX_ATTEMPTS,
        });
        if (result.status === 'sent') {
          const providerMessageId = result.providerMessageId;
          const sentAt = outbound.clock.now();
          await withTransaction(outbound.pool, async (client) => {
            await client.query(
              `update broadcast_recipients set send_status = 'sent', provider_message_id = $4, skip_reason = null
                where shop_id = $1 and broadcast_id = $2 and id = $3 and send_status in ('queued', 'failed')`,
              [shopId, broadcast.id, row.id, providerMessageId],
            );
            await client.query('update broadcasts set sent_at = coalesce(sent_at, $3) where shop_id = $1 and id = $2', [shopId, broadcast.id, sentAt]);
          });
          counts.sent++;
        } else if (result.status === 'refused') {
          const optedOut = result.reason === 'consent_off';
          const message = result.message;
          await withTransaction(outbound.pool, async (client) => {
            if (optedOut) await skipRow(client, shopId, broadcast.id, row.id, BROADCAST_SKIP_OPTED_OUT);
            else await failRow(client, shopId, broadcast.id, row.id, message);
          });
          if (optedOut) counts.skipped++;
          else counts.failed++;
        } else {
          const reason = result.reason;
          await withTransaction(outbound.pool, (client) => failRow(client, shopId, broadcast.id, row.id, reason));
          counts.failed++;
          providerFailed = true;
        }
      }
      await withTransaction(outbound.pool, (client) => finishIfDone(client, shopId, broadcast.id));
      log(`[broadcast] ${code} batch ${batch}: ${counts.sent} sent, ${counts.skipped} skipped, ${counts.failed} failed`);
      if (providerFailed) throw new Error(`broadcast ${code} batch ${batch}: some messages were not handed to WhatsApp`);
    },
  };
}
