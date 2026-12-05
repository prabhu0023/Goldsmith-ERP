/**
 * Delivery receipts on broadcast recipients (EP-34-S11): the WhatsApp receipt applied to an
 * OutboundMessage sent for a broadcast (whatsapp/receipts.ts) is copied onto the recipient row with
 * the same provider message id. The status moves forward only (sent, delivered, read); a failure is
 * final and keeps the redacted reason; a read receipt that arrives first also fills delivered_at
 * (S11 AC4). "Opened" is the read receipt (opened_at).
 */
import type { DeliveryStatus } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import type { Receipt } from '../whatsapp/receipts.js';
import { redactWhatsAppText } from '../whatsapp/whatsapp-redact.js';

const ORDER: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

/** Forward only; failed and read are final; a failure may follow anything but a failure or a read. */
function canAdvance(from: string, to: DeliveryStatus): boolean {
  if (from === 'failed' || from === 'skipped' || from === 'read') return false;
  if (to === 'failed') return true;
  return (ORDER[to] ?? -1) > (ORDER[from] ?? -1);
}

/** Apply one receipt to its broadcast recipient, if any; true when the row changed. */
export async function applyBroadcastReceipt(
  client: pg.PoolClient,
  shop: ShopContext,
  receipt: Receipt,
  fallbackReason: string | null = null,
): Promise<boolean> {
  const { rows } = await client.query<{ id: string; send_status: string }>(
    'select id, send_status from broadcast_recipients where shop_id = $1 and provider_message_id = $2 for update',
    [shop.shopId, receipt.providerMessageId],
  );
  const row = rows[0];
  if (!row || !canAdvance(row.send_status, receipt.status)) return false;
  let reason: string | null = null;
  if (receipt.status === 'failed') {
    const text = receipt.error?.message ?? receipt.error?.title;
    reason = text ? redactWhatsAppText(text) : fallbackReason;
  }
  await client.query(
    `update broadcast_recipients
        set send_status = $3,
            delivered_at = case when $3 in ('delivered', 'read') then coalesce(delivered_at, $4) else delivered_at end,
            opened_at = case when $3 = 'read' then coalesce(opened_at, $4) else opened_at end,
            skip_reason = case when $3 = 'failed' then $5 else skip_reason end
      where shop_id = $1 and id = $2`,
    [shop.shopId, row.id, receipt.status, receipt.at, reason],
  );
  return true;
}
