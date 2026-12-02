/**
 * Delivery receipts on wishes (EP-33-S12): the WhatsApp receipt applied to an OutboundMessage
 * sent for a wish (whatsapp/receipts.ts) is copied onto the wish with the same provider message
 * id. The status moves forward only (a late "sent" after "delivered" changes nothing, S12 AC5;
 * read counts as delivered); a failure keeps the provider's error as the reason (S12 AC2).
 */
import { canAdvanceWishStatus, type WishStatus, wishStatusOfReceipt } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import type { Receipt } from '../whatsapp/receipts.js';
import { redactWhatsAppText } from '../whatsapp/whatsapp-redact.js';
/**
 * Apply one receipt to its wish, if any; true when the wish changed. `fallbackReason` is the
 * OutboundMessage's reason (receiptFailureReason), kept when the provider's error has no text.
 */
export async function applyWishReceipt(
  client: pg.PoolClient,
  shop: ShopContext,
  receipt: Receipt,
  fallbackReason: string | null = null,
): Promise<boolean> {
  const { rows } = await client.query<{ id: string; delivery_status: WishStatus }>(
    'select id, delivery_status from wishes where shop_id = $1 and provider_message_id = $2 for update',
    [shop.shopId, receipt.providerMessageId],
  );
  const wish = rows[0];
  if (!wish) return false;
  const to = wishStatusOfReceipt(receipt.status);
  if (!canAdvanceWishStatus(wish.delivery_status, to)) return false;
  let reason: string | null = null;
  if (to === 'failed') {
    const text = receipt.error?.message ?? receipt.error?.title;
    reason = text ? redactWhatsAppText(text) : fallbackReason;
  }
  await client.query(
    `update wishes set delivery_status = $3, failure_reason = case when $3 = 'failed' then $4 else failure_reason end
      where shop_id = $1 and id = $2`,
    [shop.shopId, wish.id, to, reason],
  );
  return true;
}
