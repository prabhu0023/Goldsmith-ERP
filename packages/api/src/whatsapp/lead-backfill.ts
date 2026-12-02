/**
 * The `whatsapp-lead-backfill` job (FU-EP12-03, EP-29): before EP-29 the webhook job handed each
 * message to a lead intake that made no lead, so those InboundMessages were processed with no
 * handed_to_lead_code. This job hands each such message (not an opt-out) to the EP-29 intake once,
 * with its text, kept media, replied-to OutboundMessage and received time, and sets
 * handed_to_lead_code. The lead arrives, and its SLA starts, at the backfill time; the intake
 * message keeps the original received time. An old message therefore does not breach its SLA and
 * send late notices the moment it is handed over. Rows are locked `for update skip locked`; a handed row no longer matches, so
 * a second run does nothing. Notes about media that was not kept were not stored, so they are not
 * on a backfilled lead. Scheduled once at each start for the installation shop (src/index.ts).
 */
import { intakePhoneLabel } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import { scheduleJob } from '../jobs/job-store.js';
import { intakeInboundMessage } from '../leads/intake.js';
type Queryable = pg.Pool | pg.PoolClient;
export const WHATSAPP_LEAD_BACKFILL_JOB = 'whatsapp-lead-backfill';
const MAX_ATTEMPTS = 5;
interface UnhandedRow {
  id: string;
  provider_message_id: string;
  sender_phone: string;
  text: string | null;
  media_file_ids: string[];
  received_at: Date;
  replied_code: string | null;
}
export const whatsappLeadBackfillJob: JobDefinition = {
  name: WHATSAPP_LEAD_BACKFILL_JOB,
  label: 'WhatsApp lead backfill',
  schedule: { kind: 'delay' },
  maxAttempts: MAX_ATTEMPTS,
  async handler(tx, ctx) {
    const { rows } = await tx.client.query<UnhandedRow>(
      `select m.id, m.provider_message_id, m.sender_phone, m.text, m.media_file_ids, m.received_at, o.code as replied_code
         from whatsapp_inbound_messages m
         left join whatsapp_outbound_messages o on o.shop_id = m.shop_id and o.id = m.replied_to_outbound_id
        where m.shop_id = $1 and m.processed_at is not null and m.handed_to_lead_code is null and not m.opt_out
        order by m.received_at, m.id
        for update of m skip locked`,
      [ctx.shop.shopId],
    );
    for (const row of rows) {
      const { leadCode } = await intakeInboundMessage(tx, ctx.shop, ctx.now, {
        channel: 'whatsapp',
        providerMessageId: row.provider_message_id,
        emailMessageId: null,
        threadId: intakePhoneLabel(row.sender_phone),
        senderPhone: row.sender_phone,
        senderAddress: null,
        senderName: null,
        subject: null,
        receivedAt: row.received_at,
        leadArrivedAt: ctx.now,
        text: row.text,
        fileCodes: row.media_file_ids,
        notKeptNotes: [],
        repliedToOutboundCode: row.replied_code,
      });
      await tx.client.query('update whatsapp_inbound_messages set handed_to_lead_code = $3 where shop_id = $1 and id = $2', [
        ctx.shop.shopId,
        row.id,
        leadCode,
      ]);
    }
    if (rows.length > 0) console.log(`[whatsapp] lead backfill handed ${rows.length} message(s) to lead intake`);
  },
};
/** Queue one backfill run for `shop`, due now, keyed by the start time. */
export async function scheduleWhatsAppLeadBackfill(client: Queryable, shop: ShopContext, now: Date): Promise<void> {
  await scheduleJob(client, shop, {
    jobName: WHATSAPP_LEAD_BACKFILL_JOB,
    runKey: now.toISOString(),
    dueAt: now,
    maxAttempts: MAX_ATTEMPTS,
    now,
  });
}
