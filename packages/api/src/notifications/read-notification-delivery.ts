/**
 * Read Notification delivery status (EP-11-S13 AC5): for one notice, each channel's row of the
 * same event and recipient with its status, sent and read times and attempts. Owner only, by the
 * central permission check; a code the shop does not have answers not_found.
 */
import type { contract, DeliveryStatus, NotificationChannel } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';

const ORDER: Record<NotificationChannel, number> = { app: 0, whatsapp: 1, email: 2 };

export const readNotificationDelivery: Handler<typeof contract.readNotificationDelivery> = async (tx, ctx, input) => {
  const found = await tx.client.query<{ source_key: string; recipient_user_id: string }>(
    'select source_key, recipient_user_id from notifications where shop_id = $1 and code = $2',
    [ctx.shop.shopId, input.id],
  );
  const notice = found.rows[0];
  if (!notice) throw new NotFoundError('Notification', input.id);
  const { rows } = await tx.client.query<{
    channel: NotificationChannel;
    status: DeliveryStatus;
    sent_at: Date | null;
    read_at: Date | null;
    attempts: number;
  }>(
    `select channel, status, sent_at, read_at, attempts from notifications
      where shop_id = $1 and source_key = $2 and recipient_user_id = $3`,
    [ctx.shop.shopId, notice.source_key, notice.recipient_user_id],
  );
  const deliveries = rows
    .sort((a, b) => ORDER[a.channel] - ORDER[b.channel])
    .map((r) => ({
      channel: r.channel,
      status: r.status,
      sentAt: r.sent_at?.toISOString() ?? null,
      readAt: r.read_at?.toISOString() ?? null,
      attempts: r.attempts,
    }));
  return { ok: true, deliveries };
};
