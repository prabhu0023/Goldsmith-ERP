/**
 * Read Lead (EP-28-S3 AC5, S4 AC4, S6): one lead with its lines in order (weights as four-decimal
 * gram strings from integer units), the customer code the server linked, and the codes of its
 * photo files, which the web turns into signed links through readFileLinks (EP-09). An unknown
 * or other shop's lead is not_found.
 */
import { type contract, shopDate, unitsToGrams } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { leadSlaSettings, loadLead, toLeadRow } from './lead-store.js';
interface DetailRow {
  customer_name: string | null;
  phone: string | null;
  customer_code: string | null;
  needed_by: Date | null;
  note: string | null;
  lost_reason: string | null;
  sla_breached_at: Date | null;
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
      `select l.customer_name, l.phone, c.code as customer_code, l.needed_by, l.note, l.lost_reason, l.sla_breached_at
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
    },
  };
};
