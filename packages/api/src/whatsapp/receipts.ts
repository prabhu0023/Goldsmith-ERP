/**
 * Delivery, read and failure receipts (EP-12-S9, S12 AC4). The webhook job applies each receipt
 * to the OutboundMessage with the same provider message id:
 *   - the status moves forward only (queued, sent, delivered, read; failed is final), so a read
 *     receipt that arrives before the delivered one ends as read (AC2); read also fills
 *     delivered_at when it is still empty (AC1);
 *   - failed keeps the provider's error as the failure reason, naming the template, and hands
 *     the failure to the alerting hook after the job commits (AC3, S12 AC4);
 *   - a message sent for an EP-11 notification passes the receipt on to recordDeliveryReceipt,
 *     which finds the notice by the same provider id (AC4, EP-11-S13); a message sent for an
 *     EP-33 wish passes it on to applyWishReceipt the same way (EP-33-S12), and one sent for an
 *     EP-34 broadcast to applyBroadcastReceipt (EP-34-S11);
 *   - an unknown provider id is ignored and logged without the phone or text (AC6).
 */
import { canAdvanceStatus, type DeliveryStatus } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { recordDeliveryReceipt } from '../notifications/notification-store.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { applyBroadcastReceipt } from '../broadcast/broadcast-receipts.js';
import { applyWishReceipt } from '../wishes/wish-receipts.js';
import type { OutboundFailure } from './outbound.js';
import { redactWhatsAppText } from './whatsapp-redact.js';
export interface Receipt {
  providerMessageId: string;
  status: DeliveryStatus;
  /** The provider's time of the event. */
  at: Date;
  /** Meta's error on a failed receipt. */
  error?: { code?: number; title?: string; message?: string };
}
export interface ReceiptDeps {
  log: (line: string) => void;
  reportFailure?: (failure: OutboundFailure) => void | Promise<void>;
}
export const UNKNOWN_RECEIPT = '[whatsapp] receipt for an unknown message ignored';
/** The stored reason of a failed receipt: names the template (S12 AC5) and Meta's error code. */
export function receiptFailureReason(templateName: string | null, error: Receipt['error']): string {
  const what = templateName === null ? 'The session message' : `The WhatsApp template ${templateName}`;
  const code = error?.code === undefined ? '' : ` (provider error ${error.code})`;
  const text = error?.message ?? error?.title;
  return `${what} was not delivered${code}${text ? `: ${redactWhatsAppText(text)}` : ''}`;
}
/** Apply one receipt in the job's transaction; true when the OutboundMessage changed. */
export async function applyReceipt(tx: Tx, shop: ShopContext, receipt: Receipt, deps: ReceiptDeps): Promise<boolean> {
  const { rows } = await tx.client.query<{
    id: string;
    code: string;
    status: DeliveryStatus;
    source_kind: string | null;
    template_name: string | null;
  }>(
    `select m.id, m.code, m.status, m.source_kind, t.name as template_name
       from whatsapp_outbound_messages m
       left join whatsapp_templates t on t.shop_id = m.shop_id and t.id = m.template_id
      where m.shop_id = $1 and m.provider_message_id = $2
      for update of m`,
    [shop.shopId, receipt.providerMessageId],
  );
  const row = rows[0];
  if (!row) {
    deps.log(`${UNKNOWN_RECEIPT} (${receipt.status})`);
    return false;
  }
  if (!canAdvanceStatus(row.status, receipt.status)) return false;
  const reason = receipt.status === 'failed' ? receiptFailureReason(row.template_name, receipt.error) : null;
  await tx.client.query(
    `update whatsapp_outbound_messages
        set status = $3,
            delivered_at = case when $3 in ('delivered', 'read') then coalesce(delivered_at, $4) else delivered_at end,
            read_at = case when $3 = 'read' then coalesce(read_at, $4) else read_at end,
            failure_reason = coalesce($5, failure_reason)
      where shop_id = $1 and id = $2`,
    [shop.shopId, row.id, receipt.status, receipt.at, reason],
  );
  if (row.source_kind === 'notification') {
    await recordDeliveryReceipt(tx.client, shop, { providerMessageId: receipt.providerMessageId, status: receipt.status, at: receipt.at });
  }
  if (row.source_kind === 'wish') await applyWishReceipt(tx.client, shop, receipt, reason);
  if (row.source_kind === 'broadcast') await applyBroadcastReceipt(tx.client, shop, receipt, reason);
  if (receipt.status === 'failed') {
    const failure: OutboundFailure = {
      shopId: shop.shopId,
      messageId: row.code,
      templateName: row.template_name,
      errorCode: receipt.error?.code === undefined ? 'failed' : String(receipt.error.code),
    };
    const report =
      deps.reportFailure ??
      ((f: OutboundFailure) => deps.log(`[whatsapp] send failed for good: ${f.messageId} ${f.templateName ?? 'session'} ${f.errorCode}`));
    tx.afterCommit(async () => {
      try {
        await report(failure);
      } catch (err) {
        deps.log(`[whatsapp] failure hook failed: ${redactWhatsAppText(err)}`);
      }
    });
  }
  deps.log(`[whatsapp] ${row.code} ${receipt.status}`);
  return true;
}
