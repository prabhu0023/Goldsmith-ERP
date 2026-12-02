/**
 * List Sent wishes (EP-33-S12): the wishes queued today in Asia/Kolkata, newest first, with the
 * sender, who sent it ("System" for the 9 am run), the delivery status the provider's receipts
 * moved it to and the failure reason; and today's count of wishes sent or delivered (the server
 * half of S12 AC4). No phone, date of birth or message text.
 */
import { addShopDays, type contract, formatShopTime, shopDate, shopDateTime, type WishOccasion, type WishStatus } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
interface SentRow {
  code: string;
  customer_code: string;
  customer_name: string;
  kind: WishOccasion;
  sender_name: string | null;
  sent_by: string | null;
  delivery_status: WishStatus;
  queued_at: Date;
  sent_at: Date | null;
  failure_reason: string | null;
  template_version: number | null;
}
export const listSentWishes: Handler<typeof contract.listSentWishes> = async (tx, ctx) => {
  const date = shopDate(ctx.at.getTime());
  const start = new Date(shopDateTime(date, 0, 0));
  const end = new Date(shopDateTime(addShopDays(date, 1), 0, 0));
  const { rows } = await tx.client.query<SentRow>(
    `select w.code, c.code as customer_code, c.name as customer_name, w.kind,
            coalesce(s.wish_display_name, s.display_name, w.sender_name) as sender_name,
            u.name as sent_by, w.delivery_status, w.queued_at, w.sent_at, w.failure_reason, w.template_version
       from wishes w
       join customers c on c.shop_id = w.shop_id and c.id = w.customer_id
       left join whatsapp_sender_identities s on s.shop_id = w.shop_id and s.id = w.sender_identity_id
       left join users u on u.shop_id = w.shop_id and u.id = w.sent_by_user_id
      where w.shop_id = $1 and w.queued_at >= $2 and w.queued_at < $3
      order by w.queued_at desc, w.code desc`,
    [ctx.shop.shopId, start, end],
  );
  const count = await tx.client.query<{ n: number }>(
    `select count(*)::int as n from wishes
      where shop_id = $1 and sent_at >= $2 and sent_at < $3 and delivery_status in ('sent', 'delivered')`,
    [ctx.shop.shopId, start, end],
  );
  return {
    ok: true,
    date,
    todayCount: count.rows[0].n,
    items: rows.map((r) => ({
      id: r.code,
      customerId: r.customer_code,
      customerName: r.customer_name,
      occasion: r.kind,
      senderName: r.sender_name,
      sentBy: r.sent_by ?? 'System',
      status: r.delivery_status,
      queuedAt: r.queued_at.toISOString(),
      sentAt: r.sent_at?.toISOString() ?? null,
      sentAtLocal: r.sent_at ? formatShopTime(r.sent_at.getTime()) : null,
      failureReason: r.failure_reason,
      templateVersion: r.template_version,
    })),
  };
};
