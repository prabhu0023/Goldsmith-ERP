/**
 * Read Lead (EP-28-S3 AC5, S4 AC4, S6): one lead with its lines in order (weights as four-decimal
 * gram strings from integer units), the customer code the server linked, and the codes of its
 * photo files, which the web turns into signed links through readFileLinks (EP-09). An unknown
 * or other shop's lead is not_found.
 *
 * For lead-review (EP-29-S8, S12 AC4) it also returns what the customer sent: the lead's message
 * (the intake's text plus its not-kept notes), the sender and received time of the first copy
 * (inbound_messages; the lead's phone and arrival for a lead with no stored message), the fields
 * the system read with "sure" / "check this" decided here so every screen agrees, and the number
 * of copies when more than one arrived.
 */
import { type contract, shopDate, unitsToGrams } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { leadSlaSettings, loadLead, toLeadRow } from './lead-store.js';
interface DetailRow {
  customer_name: string | null;
  phone: string | null;
  message: string | null;
  customer_code: string | null;
  needed_by: Date | null;
  note: string | null;
  lost_reason: string | null;
  sla_breached_at: Date | null;
}
interface FieldRow {
  field_key: string;
  label: string;
  value: string | null;
  flagged: boolean;
}
interface InboundRow {
  raw_text: string | null;
  sender_label: string | null;
  received_at: Date;
}
interface ItemRow {
  name: string | null;
  style: string | null;
  qty: number | null;
  approx_weight_units: string | number | null;
}
export const readLead: Handler<typeof contract.readLead> = async (tx, ctx, input) => {
  const lead = await loadLead(tx.client, ctx.shop, input.leadId);
  const detail = (
    await tx.client.query<DetailRow>(
      `select l.customer_name, l.phone, l.message, c.code as customer_code, l.needed_by, l.note, l.lost_reason, l.sla_breached_at
         from leads l left join customers c on c.shop_id = l.shop_id and c.id = l.customer_id
        where l.shop_id = $1 and l.id = $2`,
      [ctx.shop.shopId, lead.id],
    )
  ).rows[0];
  const items = await tx.client.query<ItemRow>(
    'select name, style, qty, approx_weight_units from lead_items where shop_id = $1 and lead_id = $2 order by position',
    [ctx.shop.shopId, lead.id],
  );
  const files = await tx.client.query<{ code: string }>(
    `select f.code from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
      where a.shop_id = $1 and a.lead_id = $2 order by a.role, a.position`,
    [ctx.shop.shopId, lead.id],
  );
  const fields = await tx.client.query<FieldRow>(
    `select field_key, label, coalesce(corrected_value, value) as value, flagged
       from lead_fields where shop_id = $1 and lead_id = $2 order by position`,
    [ctx.shop.shopId, lead.id],
  );
  const first = (
    await tx.client.query<InboundRow>(
      `select raw_text, coalesce(sender_phone, sender_address) as sender_label, received_at
         from inbound_messages where shop_id = $1 and lead_id = $2 and duplicate_of is null
        order by received_at, created_at limit 1`,
      [ctx.shop.shopId, lead.id],
    )
  ).rows[0];
  const copies = (
    await tx.client.query<{ count: number; last_at: Date | null }>(
      'select count(*)::int as count, max(received_at) as last_at from inbound_messages where shop_id = $1 and lead_id = $2',
      [ctx.shop.shopId, lead.id],
    )
  ).rows[0];
  const settings = await leadSlaSettings(tx.client, ctx.shop);
  return {
    ok: true,
    lead: {
      ...toLeadRow(lead, ctx.at, settings),
      customerName: detail.customer_name,
      phone: detail.phone,
      customerId: detail.customer_code,
      neededBy: detail.needed_by === null ? null : shopDate(detail.needed_by.getTime()),
      note: detail.note,
      lostReason: detail.lost_reason,
      slaBreachedAt: detail.sla_breached_at?.toISOString() ?? null,
      items: items.rows.map((row) => ({
        name: row.name,
        style: row.style,
        qty: row.qty,
        approxWeightG: row.approx_weight_units === null ? null : unitsToGrams(Number(row.approx_weight_units)),
      })),
      attachmentFileIds: files.rows.map((row) => row.code),
      message: detail.message ?? first?.raw_text ?? null,
      senderLabel: first?.sender_label ?? detail.phone,
      receivedAt: (first?.received_at ?? lead.arrived_at)?.toISOString() ?? null,
      fields: fields.rows.map((row) => ({
        key: row.field_key,
        label: row.label,
        value: row.value,
        flagged: row.flagged,
        check: row.flagged ? ('check this' as const) : ('sure' as const),
      })),
      copies: copies.count > 1 && copies.last_at !== null ? { count: copies.count, lastAt: copies.last_at.toISOString() } : null,
    },
  };
};
