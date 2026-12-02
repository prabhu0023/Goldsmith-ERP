/**
 * The provider call of a wish (EP-33-S4, S9, S12): the delayed job 'wish-send', one occurrence per
 * queued wish (run key: the wish code; a resend of a failed wish adds `<code>:<n>`). It acts only
 * on a wish still queued or failed, and sends through EP-12 sendTemplateMessage, which checks
 * consent again at the provider boundary (EP-12-S5). The provider key is
 * `wish:<customer code>:<occasion>:<year>`, so a retry or a second job for the same wish never
 * sends twice (S10). Pattern of notifications/notify-deliver.ts:
 *   - sent: the wish is marked sent in a transaction of its own at once;
 *   - refused (template, consent, phone): the wish is failed with the sentence; no retry;
 *   - a provider failure: the wish is failed with the reason in a transaction of its own, then the
 *     error is rethrown so EP-10 retries with backoff on the same row (S12 AC3).
 * Without WhatsApp (no outbound service) the wish is failed with "WhatsApp is not connected".
 */
import { WISH_MESSAGES, wishFirstName } from '@goldsmith/shared';
import type pg from 'pg';
import { withTransaction } from '../db/transaction.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import { type OutboundDeps, sendTemplateMessage } from '../whatsapp/outbound.js';
import { WISH_SEND_JOB, WISH_SEND_MAX_ATTEMPTS } from './queue-wish.js';
type Queryable = pg.Pool | pg.PoolClient;
export interface WishSendDeps {
  /** EP-12's outbound service; unset when WhatsApp is not in whatsapp mode. */
  outbound?: OutboundDeps;
  log?: (line: string) => void;
}
interface WishSendRow {
  id: string;
  code: string;
  kind: 'birthday' | 'anniversary';
  occasion_year: number;
  delivery_status: string;
  sent_by_user_id: string | null;
  customer_uuid: string;
  customer_code: string;
  customer_name: string;
  template_name: string | null;
  sender_display_name: string | null;
}
const markFailed = (client: Queryable, shopId: string, id: string, reason: string) =>
  client.query(
    `update wishes set delivery_status = 'failed', failure_reason = $3
      where shop_id = $1 and id = $2 and delivery_status in ('queued', 'failed')`,
    [shopId, id, reason],
  );
export function wishSendJob(deps: WishSendDeps = {}): JobDefinition {
  const log = deps.log ?? ((line: string) => console.log(line));
  return {
    name: WISH_SEND_JOB,
    label: 'wish send',
    schedule: { kind: 'delay' },
    maxAttempts: WISH_SEND_MAX_ATTEMPTS,
    async handler(tx, ctx) {
      const wishId = typeof ctx.payload.wishId === 'string' ? ctx.payload.wishId : null;
      if (wishId === null) return;
      // No row lock: a failed attempt records itself in another transaction (see above).
      const { rows } = await tx.client.query<WishSendRow>(
        `select w.id, w.code, w.kind, w.occasion_year, w.delivery_status, w.sent_by_user_id,
                c.id as customer_uuid, c.code as customer_code, c.name as customer_name,
                wt.provider_template_name as template_name, s.display_name as sender_display_name
           from wishes w
           join customers c on c.shop_id = w.shop_id and c.id = w.customer_id
           left join wish_templates wt on wt.shop_id = w.shop_id and wt.id = w.template_id
           left join whatsapp_sender_identities s on s.shop_id = w.shop_id and s.id = w.sender_identity_id
          where w.shop_id = $1 and w.code = $2`,
        [ctx.shop.shopId, wishId],
      );
      const row = rows[0];
      if (row?.delivery_status !== 'queued' && row?.delivery_status !== 'failed') return;
      if (!deps.outbound) {
        await markFailed(tx.client, ctx.shop.shopId, row.id, WISH_MESSAGES.notConnected);
        log(`[wishes] ${row.code} not sent: WhatsApp is not connected`);
        return;
      }
      const outbound = deps.outbound;
      const result = await sendTemplateMessage(outbound, ctx.shop, {
        templateName: row.template_name ?? `wish_${row.kind}`,
        recipient: { type: 'customer', id: row.customer_uuid },
        sender: row.sender_display_name ?? undefined,
        params: [wishFirstName(row.customer_name)],
        idempotencyKey: `wish:${row.customer_code}:${row.kind}:${row.occasion_year}`,
        source: { kind: 'wish', id: row.code, requestedByUserId: row.sent_by_user_id ?? undefined },
        finalAttempt: ctx.attempt >= WISH_SEND_MAX_ATTEMPTS,
      });
      if (result.status === 'sent') {
        await withTransaction(outbound.pool, (client) =>
          client.query(
            `update wishes w
                set delivery_status = 'sent', sent_at = $3, provider_message_id = $4, failure_reason = null,
                    sender_identity_id = coalesce(w.sender_identity_id,
                      (select m.sender_identity_id from whatsapp_outbound_messages m where m.shop_id = w.shop_id and m.code = $5))
              where w.shop_id = $1 and w.id = $2 and w.delivery_status in ('queued', 'failed')`,
            [ctx.shop.shopId, row.id, outbound.clock.now(), result.providerMessageId, result.messageId],
          ),
        );
        log(`[wishes] ${row.code} sent`);
        return;
      }
      if (result.status === 'refused') {
        await markFailed(tx.client, ctx.shop.shopId, row.id, result.message);
        log(`[wishes] ${row.code} refused (${result.reason})`);
        return;
      }
      await withTransaction(outbound.pool, (client) => markFailed(client, ctx.shop.shopId, row.id, result.reason));
      throw new Error(`wish ${row.code} send failed: ${result.messageId}`);
    },
  };
}
