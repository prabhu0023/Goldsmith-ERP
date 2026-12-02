/**
 * Confirm lead (EP-29-S9, S14): staff checked a lead that needs a glance against what the customer
 * sent, fixed what was wrong and kept it. Under the lead row lock the lead must still need a glance
 * ("This lead has already been opened." otherwise, which settles two keeps at once); then the name,
 * the items and the date are checked, and the write goes through the version staff read. The lead
 * becomes `opened` and `clean`, taken by the caller now; the customer is linked by the phone match
 * (G7), or keeps its link while the phone is unchanged. The lines are replaced when they changed.
 * Every field loses its flag and each changed field keeps the new value and who set it. The audit
 * entry holds each changed field's read and kept value (weights in units, the date as YYYY-MM-DD,
 * a name or phone only as "changed"). The SLA timer keeps running: `opened` still counts.
 */
import { type contract, DomainError, LEAD_MESSAGES, leadAlertPayload, shopDate, shopDateTime } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { insertScoped } from '../db/shop-context.js';
import { updateVersioned } from '../db/versioned.js';
import { leadSlaTimerAfterTransition } from '../jobs/handlers/lead-sla.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
import { customerFor } from './create-lead.js';
import { loadLead } from './lead-store.js';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const optionalText = (text: string | null | undefined): string | null => {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};
/** A YYYY-MM-DD date that exists; empty is null; anything else is refused with the keep sentence. */
function keptDate(text: string | null): string | null {
  const date = optionalText(text);
  if (date === null) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const real = m && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().startsWith(date);
  if (!real) throw new DomainError(LEAD_MESSAGES.keepNeededByDate);
  return date;
}
/** "18 Nov 2026" for 2026-11-18. */
const dateLabel = (date: string): string => {
  const [year, month, day] = date.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
};
interface Line {
  name: string;
  style: string | null;
  qty: number;
  /** Integer units of 0.0001 g. */
  approxWeightG: number | null;
}
/** "2 × Temple Haram (Chettinad), 1 × Kundan Choker". */
const linesLabel = (lines: readonly Line[]): string =>
  lines.map((l) => `${l.qty} × ${l.name}${l.style ? ` (${l.style})` : ''}`).join(', ');
interface StoredLead {
  customer_name: string | null;
  phone: string | null;
  customer_id: string | null;
  needed_by: Date | null;
}
export const confirmLead: Handler<typeof contract.confirmLead> = async (tx, ctx, input) => {
  const lead = await loadLead(tx.client, ctx.shop, input.leadId, true);
  if (lead.state !== 'needs_glance') throw new DomainError(LEAD_MESSAGES.alreadyOpened);
  const customerName = input.customerName.trim();
  if (customerName === '') throw new DomainError(LEAD_MESSAGES.nameRequired);
  const lines: Line[] = input.items.map((item) => ({
    name: item.name.trim(),
    style: optionalText(item.style),
    qty: item.qty,
    approxWeightG: item.approxWeightG ?? null,
  }));
  if (lines.length === 0) throw new DomainError(LEAD_MESSAGES.keepItemRequired);
  if (lines.some((line) => line.name === '')) throw new DomainError(LEAD_MESSAGES.itemNameRequired);
  const neededBy = keptDate(input.neededBy);
  const stored = (
    await tx.client.query<StoredLead>('select customer_name, phone, customer_id, needed_by from leads where shop_id = $1 and id = $2', [
      ctx.shop.shopId,
      lead.id,
    ])
  ).rows[0];
  const storedLines: Line[] = (
    await tx.client.query<{ name: string | null; style: string | null; qty: number | null; approx_weight_units: string | null }>(
      'select name, style, qty, approx_weight_units from lead_items where shop_id = $1 and lead_id = $2 order by position',
      [ctx.shop.shopId, lead.id],
    )
  ).rows.map((row) => ({
    name: row.name ?? '',
    style: row.style,
    qty: row.qty ?? 1,
    approxWeightG: row.approx_weight_units === null ? null : Number(row.approx_weight_units),
  }));
  const phone = input.phone === undefined ? stored.phone : optionalText(input.phone);
  const storedNeededBy = stored.needed_by === null ? null : shopDate(stored.needed_by.getTime());
  const changed = {
    customer: customerName !== (stored.customer_name ?? ''),
    phone: phone !== stored.phone,
    items: JSON.stringify(lines) !== JSON.stringify(storedLines),
    neededBy: neededBy !== storedNeededBy,
  };
  // G7: the phone match links the customer; with no match the link stays only for the same phone.
  const match = await customerFor(tx, ctx, phone);
  const customerId = match?.id ?? (changed.phone ? null : stored.customer_id);
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'leads',
    id: lead.id,
    expectedVersion: input.version,
    set: {
      state: 'opened',
      confidence: 'clean',
      customer_name: customerName,
      phone,
      customer_id: customerId,
      needed_by: neededBy === null ? null : new Date(shopDateTime(neededBy, 0, 0)),
      taken_by: ctx.by.id,
      taken_at: ctx.at,
    },
  });
  if (changed.items) {
    await tx.client.query('delete from lead_items where shop_id = $1 and lead_id = $2', [ctx.shop.shopId, lead.id]);
    for (const [position, line] of lines.entries()) {
      await insertScoped(tx.client, ctx.shop, 'lead_items', {
        lead_id: lead.id,
        position,
        name: line.name,
        style: line.style,
        qty: line.qty,
        approx_weight_units: line.approxWeightG,
      });
    }
  }
  await tx.client.query('update lead_fields set flagged = false where shop_id = $1 and lead_id = $2', [ctx.shop.shopId, lead.id]);
  const corrections: Array<[key: string, value: string]> = [];
  if (changed.customer) corrections.push(['customer', customerName]);
  if (changed.phone) corrections.push(['phone', phone ?? '']);
  if (changed.items) corrections.push(['items', linesLabel(lines)]);
  if (changed.neededBy) corrections.push(['neededBy', neededBy === null ? '' : dateLabel(neededBy)]);
  for (const [key, value] of corrections) {
    await tx.client.query(
      'update lead_fields set corrected_value = $3, corrected_by = $4 where shop_id = $1 and lead_id = $2 and field_key = $5',
      [ctx.shop.shopId, lead.id, value, ctx.by.id, key],
    );
  }
  // Only changed fields are kept by auditChange; a name or phone is "changed", never its value.
  const before: Record<string, unknown> = { state: 'needs_glance' };
  const after: Record<string, unknown> = { state: 'opened', takenBy: ctx.by.name };
  if (changed.customer) after.customerName = 'changed';
  if (changed.phone) after.phone = 'changed';
  if (changed.items) {
    before.items = storedLines;
    after.items = lines;
  }
  if (changed.neededBy) {
    before.neededBy = storedNeededBy;
    after.neededBy = neededBy;
  }
  await auditChange(tx, ctx, {
    kind: 'lead_confirmed',
    entityType: 'lead',
    entityId: lead.code,
    ref: lead.code,
    summary: `Lead ${lead.code} checked and kept`,
    before,
    after,
  });
  await leadSlaTimerAfterTransition(tx.client, ctx.shop, { leadId: lead.id, state: 'opened' });
  // The new state rides on "Lead arrived / passed its SLA", so the row leaves Needs a glance everywhere.
  await emitLiveEvent(tx, ctx.shop, 'lead.alert', {
    entityId: lead.code,
    entityVersion: updated.version,
    at: ctx.at,
    payload: leadAlertPayload({ state: 'opened', source: lead.source }),
  });
  return { ok: true, lead: { leadId: lead.code, state: 'opened', confidence: 'clean', version: updated.version } };
};
