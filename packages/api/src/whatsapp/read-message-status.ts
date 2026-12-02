/**
 * Read Message status (EP-12-S9): one WhatsApp message's status and times, never its phone or
 * values. The owner reads any message; staff only a broadcast send they asked for; any other
 * message answers forbidden, and a code the shop does not have answers not_found.
 */
import type { contract, DeliveryStatus, RecipientType } from '@goldsmith/shared';
import { ForbiddenError, NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
export const MESSAGE_STATUS_REFUSED = "Only the owner can see this message's status.";
export const readWhatsAppMessageStatus: Handler<typeof contract.readWhatsAppMessageStatus> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<{
    code: string;
    template_name: string | null;
    session: boolean;
    recipient_type: RecipientType;
    status: DeliveryStatus;
    sent_at: Date | null;
    delivered_at: Date | null;
    read_at: Date | null;
    failure_reason: string | null;
    source_kind: string | null;
    requested_by_user_id: string | null;
  }>(
    `select m.code, t.name as template_name, m.session, m.recipient_type, m.status, m.sent_at, m.delivered_at, m.read_at,
            m.failure_reason, m.source_kind, m.requested_by_user_id
       from whatsapp_outbound_messages m
       left join whatsapp_templates t on t.shop_id = m.shop_id and t.id = m.template_id
      where m.shop_id = $1 and m.code = $2`,
    [ctx.shop.shopId, input.id],
  );
  const m = rows[0];
  if (!m) throw new NotFoundError('WhatsApp message', input.id);
  if (ctx.by.role !== 'owner' && !(m.source_kind === 'broadcast' && m.requested_by_user_id === ctx.by.id)) {
    throw new ForbiddenError(MESSAGE_STATUS_REFUSED);
  }
  return {
    ok: true,
    message: {
      id: m.code,
      templateName: m.template_name,
      session: m.session,
      recipientType: m.recipient_type,
      status: m.status,
      sentAt: m.sent_at?.toISOString() ?? null,
      deliveredAt: m.delivered_at?.toISOString() ?? null,
      readAt: m.read_at?.toISOString() ?? null,
      failureReason: m.failure_reason,
    },
  };
};
