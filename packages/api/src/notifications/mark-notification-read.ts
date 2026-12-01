/**
 * Mark a notification read (EP-11-S10 AC3, AC4): only the caller's own in-app notice; another
 * user's, or an unknown code, answers not_found and changes nothing. Read is one-way: an item
 * already read answers ok and stays as it is. The change is pushed to every stream of the
 * recipient ("Notification changed"), so the unread count drops on each device. Not audited: an
 * operational record, not a business change (epic section 13; AUDIT_EXEMPT_OPERATIONS).
 */
import type { contract } from '@goldsmith/shared';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';

export const markNotificationRead: Handler<typeof contract.markNotificationRead> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<{ id: string; read_at: Date | null }>(
    `select id, read_at from notifications
      where shop_id = $1 and code = $2 and recipient_user_id = $3 and channel = 'app'
      for update`,
    [ctx.shop.shopId, input.id, ctx.by.id],
  );
  const row = rows[0];
  if (!row) throw new NotFoundError('Notification', input.id);
  if (row.read_at !== null) return { ok: true };
  const updated = await tx.client.query<{ version: number }>(
    `update notifications set status = 'read', read_at = $3 where shop_id = $1 and id = $2 returning version`,
    [ctx.shop.shopId, row.id, ctx.at],
  );
  await emitLiveEvent(tx, ctx.shop, 'notification.changed', {
    entityId: input.id,
    entityVersion: updated.rows[0].version,
    at: ctx.at,
    recipientUserId: ctx.by.id,
  });
  return { ok: true };
};
