/**
 * Send Showcase (EP-34-S13): a built showcase goes to one opted-in customer or to a broadcast
 * audience, as a WhatsApp template message with the first name and a link to the public page (no
 * photos inside WhatsApp, D8). Every check comes before the first write, so a refusal leaves
 * nothing behind:
 *   - an older version is refused (409); a showcase already sent is refused; no pieces is refused;
 *   - every piece must be in stock; the first that is not is named;
 *   - WhatsApp quiet hours (21:00 to 09:00 Asia/Kolkata): from 21:00 the send is refused with the
 *     broadcast sentence; before 09:00 it is accepted and the job is due at 09:00 (whatsappSendAt).
 * To one person: the customer must be active and opted in at send time (consentAtSend), else
 * "<name> is not opted in to WhatsApp, so nothing was sent."; the showcase gets the customer and
 * the sent time, a new link is issued (its token is derived and held, never stored or audited) and
 * one `showcase-send` job is scheduled (showcase-send-job.ts). To an audience: a broadcast is made
 * from the showcase's pieces with the `showcase` template and started through startBroadcast, so
 * every broadcast rule applies (consent, approved template, stock, quiet hours, audit); the
 * showcase row is reused, not copied. showcase_sent holds the customer code or the audience, the
 * recipient count and the piece tags: no phone, no name, no token.
 */
import {
  BROADCAST_MESSAGES,
  type contract,
  DomainError,
  QUIET_HOURS,
  shopDate,
  shopDateTime,
  whatsappSendAt,
} from '@goldsmith/shared';
import { appendAudit, holdSecrets } from '../audit/audit-writer.js';
import { consentAtSend } from '../customers/consent-at-send.js';
import { ApiError, NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { scheduleJob } from '../jobs/job-store.js';
import { notApprovedSentence } from '../whatsapp/outbound.js';
import { approvalsOf, nextBroadcastCode } from './broadcast-store.js';
import { issueShowcaseLink } from './showcase-link-token.js';
import { readShowcaseRow, SHOWCASE_CONFLICT, showcasePieces, showcaseTemplate } from './showcase-store.js';
import { SHOWCASE_SEND_JOB, SHOWCASE_SEND_MAX_ATTEMPTS } from './showcase-send-job.js';
import { startBroadcast, type ShowcaseLinkConfig } from './start-broadcast.js';
export const createSendShowcase =
  (link: ShowcaseLinkConfig): Handler<typeof contract.sendShowcase> =>
  async (tx, ctx, input) => {
    const { client } = tx;
    const shopId = ctx.shop.shopId;
    const now = ctx.at;
    const showcase = await readShowcaseRow(client, ctx.shop, input.showcaseId, true);
    if (showcase.sent_at !== null) throw new DomainError(BROADCAST_MESSAGES.showcaseAlreadySent);
    if (showcase.version !== input.version) throw new ApiError('conflict', SHOWCASE_CONFLICT);
    const pieces = await showcasePieces(client, ctx.shop, showcase.id);
    if (pieces.length === 0) throw new DomainError(BROADCAST_MESSAGES.showcaseNoPieces);
    const gone = pieces.find((p) => p.status !== 'in_stock');
    if (gone) throw new DomainError(BROADCAST_MESSAGES.notInStock(gone.tag_no));
    if (now.getTime() >= shopDateTime(shopDate(now.getTime()), QUIET_HOURS.fromHour, 0)) throw new DomainError(BROADCAST_MESSAGES.quietHours);
    if (!link.key) throw new Error('Showcase links need SESSION_SECRET');
    const template = await showcaseTemplate(client, ctx.shop);
    const metaName = template?.provider_template_name_with_pieces ?? null;
    if (template === undefined || metaName === null) throw new DomainError(BROADCAST_MESSAGES.writeMessage);
    const pieceIds = pieces.map((p) => p.tag_no);
    const actor = { kind: 'user' as const, ...ctx.by };
    const to = input.to;
    if (to.kind === 'one') {
      const found = await client.query<{ id: string; code: string; name: string; status: string }>(
        'select id, code, name, status from customers where shop_id = $1 and code = $2',
        [shopId, to.customerId],
      );
      const customer = found.rows[0];
      if (customer?.status !== 'active') throw new NotFoundError('Customer', to.customerId);
      if (!(await consentAtSend(client, ctx.shop, customer.code)).allowed) throw new DomainError(BROADCAST_MESSAGES.notOptedIn(customer.name));
      if ((await approvalsOf(client, ctx.shop, [metaName])).get(metaName) !== 'approved') throw new DomainError(notApprovedSentence(metaName));
      // Every check has passed; from here the transaction writes.
      await client.query('update showcases set customer_id = $3, sent_at = $4 where shop_id = $1 and id = $2', [
        shopId,
        showcase.id,
        customer.id,
        now,
      ]);
      const issued = await issueShowcaseLink(client, ctx.shop, { showcaseId: showcase.id, key: link.key, appUrl: link.appUrl, now });
      holdSecrets(client, [issued.token, issued.url]);
      await appendAudit(client, {
        shopId,
        at: now,
        actor,
        kind: 'showcase_sent',
        entityType: 'showcase',
        entityId: showcase.code,
        summary: `Showcase ${showcase.code} sent to ${customer.code}`,
        after: { customerId: customer.code, recipientCount: 1, pieceIds },
      });
      await scheduleJob(client, ctx.shop, {
        jobName: SHOWCASE_SEND_JOB,
        runKey: showcase.code,
        dueAt: new Date(whatsappSendAt(now.getTime())),
        maxAttempts: SHOWCASE_SEND_MAX_ATTEMPTS,
        now,
        payload: { showcaseId: showcase.code, customerId: customer.code, requestedBy: ctx.by.id },
      });
      return { ok: true, id: showcase.code };
    }
    // To an audience: a broadcast over the showcase's pieces, started by the one start path.
    const code = await nextBroadcastCode(client, ctx.shop, now);
    const made = await client.query<{ id: string }>(
      `insert into broadcasts (shop_id, code, audience, message, template_id, status, created_by_user_id)
       values ($1, $2, $3, $4, $5, 'draft', $6) returning id`,
      [shopId, code, to.audience, template.text, template.id, ctx.by.id],
    );
    await client.query(
      `insert into broadcast_pieces (shop_id, broadcast_id, piece_id, position)
       select shop_id, $3, piece_id, position from showcase_pieces where shop_id = $1 and showcase_id = $2`,
      [shopId, showcase.id, made.rows[0].id],
    );
    const started = await startBroadcast(client, ctx.shop, {
      broadcastId: code,
      actor,
      now,
      link,
      showcase: { id: showcase.id, code: showcase.code },
    });
    await appendAudit(client, {
      shopId,
      at: now,
      actor,
      kind: 'showcase_sent',
      entityType: 'showcase',
      entityId: showcase.code,
      summary: `Showcase ${showcase.code} sent to ${started.recipientCount} opted-in customers (${to.audience})`,
      after: { audience: to.audience, recipientCount: started.recipientCount, pieceIds },
    });
    return { ok: true, id: showcase.code };
  };
