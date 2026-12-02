/**
 * The `whatsapp-webhook` job (EP-12-S7, S8, S9, S10, S2 AC2/AC3): the work for one verified
 * webhook body, in one transaction, after the call was answered (S6).
 *
 * Each inbound message:
 *   1. is stored once: `insert … on conflict (shop_id, provider_message_id) do nothing`, so a
 *      redelivery or a second worker at the same moment adds no row (S7 AC2, AC3); received_at is
 *      the server clock (UTC) and the conversation window ends WHATSAPP_WINDOW_HOURS after the
 *      message's own timestamp (Meta's window), so a delayed or retried job does not lengthen it;
 *   2. is locked, and skipped when it was already processed (no second handoff);
 *   3. an opt-out keyword (the whole text, trimmed, any case) switches off the consent of the
 *      customer with that phone, as System (WhatsApp intake), and is not handed to lead intake
 *      (S10, S7 AC6). A phone no customer has changes nothing (S10 AC4);
 *   4. otherwise each image or document is downloaded with the provider credentials and stored
 *      through EP-09 Create Inbound file, keyed `<wamid>:<media id>` (S8 AC1, AC4); the download
 *      stops at EP-09's size limit; a refused file is a note in the handoff and the message still
 *      goes on (S8 AC3);
 *   5. is handed to lead intake with the replied-to OutboundMessage when Meta names it (S7 AC4)
 *      and the stored received_at (the lead's arrival, EP-29-S3 AC2), and handed_to_lead_code, media_file_ids and processed_at are set in this transaction
 *      (S7 AC5).
 * Each receipt goes to applyReceipt (receipts.ts) and each template status update to
 * applyTemplateStatus (templates.ts).
 */
import { isOptOutKeyword, windowEndsAt } from '@goldsmith/shared';
import type pg from 'pg';
import { SYSTEM_ACTORS } from '../audit/audit-writer.js';
import { findCustomerByPhone, recordConsentEvent } from '../customers/index.js';
import { loadCustomerForUpdate } from '../customers/customer-store.js';
import type { ShopContext } from '../db/shop-context.js';
import { tooLargeMessage } from '../files/file-limits.js';
import { type InboundFileDeps, inboundNotKeptNote, storeInboundFile } from '../files/inbound-file.js';
import type { JobCtx, JobDefinition } from '../jobs/job-definition.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { LeadIntake } from './lead-intake.js';
import type { OutboundFailure } from './outbound.js';
import { MediaTooLargeError, type WhatsAppProvider, WhatsAppProviderError } from './provider.js';
import { applyReceipt } from './receipts.js';
import { applyTemplateStatus } from './templates.js';
import { isReceiptStatus, type MessagesValue, type TemplateStatusValue, type WebhookMessage, webhookBody } from './webhook-payload.js';
import { WHATSAPP_WEBHOOK_JOB, WHATSAPP_WEBHOOK_MAX_ATTEMPTS } from './webhook-router.js';
import { redactWhatsAppText } from './whatsapp-redact.js';
export interface WebhookJobDeps {
  pool: pg.Pool;
  /** Downloads inbound media. */
  provider: WhatsAppProvider;
  intake: LeadIntake;
  /** EP-09 file storage; unset means media is not kept (a note says so). */
  files?: Omit<InboundFileDeps, 'pool'>;
  optOutKeywords: readonly string[];
  reportFailure?: (failure: OutboundFailure) => void | Promise<void>;
  /** Gets codes and outcomes only, never a phone or text. */
  log?: (line: string) => void;
}
export const STORAGE_OFF_NOTE = inboundNotKeptNote('file storage is not configured.');
const plusDigits = (phone: string): string => `+${phone.replace(/[^0-9]/g, '')}`;
const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
/** The provider's unix-seconds timestamp, or `fallback` when it is missing or not a number. */
function providerTime(timestamp: string | undefined, fallback: Date): Date {
  const seconds = Number(timestamp);
  return timestamp !== undefined && Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : fallback;
}
interface MediaOutcome {
  fileIds: string[];
  notes: string[];
}
async function keepMedia(deps: WebhookJobDeps, ctx: JobCtx, message: WebhookMessage, log: (line: string) => void): Promise<MediaOutcome> {
  const items = [message.image, message.document].filter((m) => m !== undefined);
  const out: MediaOutcome = { fileIds: [], notes: [] };
  for (const item of items) {
    if (!deps.files) {
      out.notes.push(STORAGE_OFF_NOTE);
      continue;
    }
    let media: { bytes: Buffer; mimeType: string };
    try {
      media = await deps.provider.downloadMedia(item.id, deps.files.limits.maxBytes);
    } catch (err) {
      if (err instanceof MediaTooLargeError) {
        log(`[whatsapp] media of ${message.id} is over the size limit; not kept`);
        out.notes.push(inboundNotKeptNote(tooLargeMessage(err.maxBytes)));
        continue;
      }
      // An outage is retried by the job; on the last attempt, or when Meta refuses, the message goes on with a note.
      const retry = err instanceof WhatsAppProviderError && err.kind !== 'rejected' && ctx.attempt < WHATSAPP_WEBHOOK_MAX_ATTEMPTS;
      if (retry) throw err;
      log(`[whatsapp] media of ${message.id} not downloaded: ${redactWhatsAppText(err)}`);
      out.notes.push(inboundNotKeptNote('it could not be downloaded from WhatsApp.'));
      continue;
    }
    const mimeType = item.mime_type ?? media.mimeType;
    const stored = await storeInboundFile({ ...deps.files, pool: deps.pool }, ctx.shop, {
      channel: 'whatsapp',
      messageKey: `${message.id}:${item.id}`,
      bytes: media.bytes,
      originalName: item.filename ?? `whatsapp-${item.id}.${EXTENSIONS[mimeType] ?? 'bin'}`,
    });
    if (stored.kept) out.fileIds.push(stored.fileId);
    else out.notes.push(inboundNotKeptNote(stored.reason));
  }
  return out;
}
async function processMessage(
  tx: Tx,
  ctx: JobCtx,
  deps: WebhookJobDeps,
  message: WebhookMessage,
  log: (line: string) => void,
): Promise<void> {
  const shop: ShopContext = ctx.shop;
  const phone = plusDigits(message.from);
  const text = message.text?.body ?? null;
  const receivedAt = ctx.now;
  const windowEnds = new Date(windowEndsAt(providerTime(message.timestamp, receivedAt).getTime()));
  await tx.client.query(
    `insert into whatsapp_inbound_messages (shop_id, provider_message_id, sender_phone, text, received_at, window_ends_at, dedupe_key)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (shop_id, provider_message_id) do nothing`,
    [shop.shopId, message.id, phone, text, receivedAt, windowEnds, `whatsapp:${message.id}`],
  );
  const { rows } = await tx.client.query<{ id: string; processed_at: Date | null; received_at: Date }>(
    'select id, processed_at, received_at from whatsapp_inbound_messages where shop_id = $1 and provider_message_id = $2 for update',
    [shop.shopId, message.id],
  );
  const row = rows[0];
  if (!row || row.processed_at !== null) return;
  if (text !== null && isOptOutKeyword(text, deps.optOutKeywords)) {
    const match = await findCustomerByPhone(tx.client, shop, phone);
    if (match) {
      const customer = await loadCustomerForUpdate(tx, shop, match.id);
      await recordConsentEvent(tx.client, shop, {
        customerId: customer.id,
        customerCode: customer.code,
        kind: 'opt_out',
        source: 'whatsapp_reply',
        actor: { kind: 'system', name: SYSTEM_ACTORS.whatsappIntake },
        at: ctx.now,
        reason: `Opt-out keyword received in WhatsApp message ${message.id}`,
      });
    }
    await tx.client.query('update whatsapp_inbound_messages set opt_out = true, processed_at = $3 where shop_id = $1 and id = $2', [
      shop.shopId,
      row.id,
      ctx.now,
    ]);
    log(`[whatsapp] message ${message.id}: opt-out keyword${match ? '' : ' from a phone no customer has'}`);
    return;
  }
  const media = await keepMedia(deps, ctx, message, log);
  let replied: { id: string; code: string } | undefined;
  if (message.context?.id) {
    const found = await tx.client.query<{ id: string; code: string }>(
      'select id, code from whatsapp_outbound_messages where shop_id = $1 and provider_message_id = $2',
      [shop.shopId, message.context.id],
    );
    replied = found.rows[0];
  }
  const lead = await deps.intake.handOff(tx, shop, {
    inboundMessageId: message.id,
    senderPhone: phone,
    text,
    mediaFileIds: media.fileIds,
    notKeptNotes: media.notes,
    repliedToOutboundCode: replied?.code ?? null,
    receivedAt: row.received_at,
  });
  await tx.client.query(
    `update whatsapp_inbound_messages
        set media_file_ids = $3, replied_to_outbound_id = $4, handed_to_lead_code = $5, processed_at = $6
      where shop_id = $1 and id = $2`,
    [shop.shopId, row.id, media.fileIds, replied?.id ?? null, lead?.leadCode ?? null, ctx.now],
  );
  log(`[whatsapp] message ${message.id} handed to lead intake${lead ? ` as ${lead.leadCode}` : ''}`);
}
const TEMPLATE_EVENTS: Record<string, 'approved' | 'rejected'> = { APPROVED: 'approved', REJECTED: 'rejected' };
export function whatsappWebhookJob(deps: WebhookJobDeps): JobDefinition {
  const log = deps.log ?? console.log;
  return {
    name: WHATSAPP_WEBHOOK_JOB,
    label: SYSTEM_ACTORS.whatsappIntake,
    schedule: { kind: 'delay' },
    maxAttempts: WHATSAPP_WEBHOOK_MAX_ATTEMPTS,
    async handler(tx, ctx) {
      const parsed = webhookBody.safeParse(ctx.payload);
      if (!parsed.success) {
        log(`[whatsapp] webhook job ${ctx.runCode} has a body it cannot read; skipped`);
        return;
      }
      for (const entry of parsed.data.entry) {
        for (const change of entry.changes) {
          // The schema refuses a known field with another shape, so the casts below hold.
          if (change.field === 'messages') {
            const value = change.value as MessagesValue;
            for (const message of value.messages ?? []) await processMessage(tx, ctx, deps, message, log);
            for (const status of value.statuses ?? []) {
              if (!isReceiptStatus(status.status)) {
                log('[whatsapp] receipt with a status this code does not apply ignored');
                continue;
              }
              await applyReceipt(
                tx,
                ctx.shop,
                {
                  providerMessageId: status.id,
                  status: status.status,
                  at: providerTime(status.timestamp, ctx.now),
                  error: status.errors?.[0],
                },
                { log, reportFailure: deps.reportFailure },
              );
            }
          } else if (change.field === 'message_template_status_update') {
            const value = change.value as TemplateStatusValue;
            const status = TEMPLATE_EVENTS[value.event];
            if (!status) continue;
            await applyTemplateStatus(tx.client, ctx.shop, {
              providerTemplateId: value.message_template_id,
              name: value.message_template_name,
              status,
              reason: value.reason ?? null,
              at: ctx.now,
            });
          }
        }
      }
    },
  };
}
