/**
 * Create Lead by hand (EP-28-S2 to S5): staff type a walk-in or a phone call at the counter. The
 * lead is always `opened`, source `counter`, arrived at the server time and taken by the caller;
 * its SLA limit is the current setting. The server links the customer from its own phone match
 * (never a sent id). Photos are files the caller uploaded (EP-09) and not yet attached anywhere.
 * The lead, its lines, the SLA timer, the photo attachments, the audit entry and the live event
 * share one transaction. The audit entry holds the customer code, never the name or phone.
 */
import { assertLeadDraft, type contract, LEAD_MESSAGES, leadAlertPayload, leadTitle, shopDateTime } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { findCustomerByPhone } from '../customers/index.js';
import { attach } from '../files/attachments.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
import { readShopSettings } from '../settings/settings-store.js';
import { insertLead } from './lead-store.js';
const optionalText = (text: string | null | undefined): string | null => {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};
/** A YYYY-MM-DD shop date that exists, as the instant of its midnight in Asia/Kolkata; empty is null. */
function neededByInstant(text: string | null | undefined): Date | null {
  const date = optionalText(text);
  if (date === null) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const real = m && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().startsWith(date);
  if (!real) throw new ValidationError('neededBy', LEAD_MESSAGES.neededByDate);
  return new Date(shopDateTime(date, 0, 0));
}
interface FreeFile {
  id: string;
  code: string;
}
/** Each file must be an image in the shop, uploaded by the caller, not removed and attached nowhere (EP-28-S4 AC5). */
async function freeFilesOf(tx: Tx, ctx: OperationCtx, codes: readonly string[]): Promise<FreeFile[]> {
  if (codes.length === 0) return [];
  const unique = [...new Set(codes)];
  // Lock the files first, then check them in a new statement: a create that attached one of them
  // while this one waited on the lock has committed by now, and the fresh read sees its attachment.
  await tx.client.query('select 1 from stored_files where shop_id = $1 and code = any($2::text[]) order by id for update', [
    ctx.shop.shopId,
    unique,
  ]);
  const { rows } = await tx.client.query<FreeFile>(
    `select f.id, f.code from stored_files f
      where f.shop_id = $1 and f.code = any($2::text[]) and f.uploaded_by = $3 and f.removed_at is null
        and f.content_type like 'image/%'
        and not exists (select 1 from attachments a where a.shop_id = f.shop_id and a.file_id = f.id)`,
    [ctx.shop.shopId, unique, ctx.by.id],
  );
  if (unique.length !== codes.length || rows.length !== unique.length) {
    throw new ValidationError('attachmentFileIds', LEAD_MESSAGES.attachmentNotFree);
  }
  return unique.map((code) => rows.find((r) => r.code === code) as FreeFile);
}
/** The uuid of the active customer who holds `phone`, by the EP-17 match; null when none does. */
export async function customerFor(tx: Tx, ctx: OperationCtx, phone: string | null): Promise<{ id: string; code: string } | null> {
  if (phone === null) return null;
  const match = await findCustomerByPhone(tx.client, ctx.shop, phone);
  if (match === null) return null;
  const { rows } = await tx.client.query<{ id: string }>('select id from customers where shop_id = $1 and code = $2', [
    ctx.shop.shopId,
    match.id,
  ]);
  return rows[0] ? { id: rows[0].id, code: match.id } : null;
}
export const createLead: Handler<typeof contract.createLead> = async (tx, ctx, input) => {
  const customerName = input.customerName.trim();
  const items = input.items.map((item) => ({
    name: item.name.trim(),
    style: optionalText(item.style),
    qty: item.qty,
    approxWeightUnits: item.approxWeightG ?? null,
  }));
  assertLeadDraft({ customerName, items });
  const neededBy = neededByInstant(input.neededBy);
  const phone = optionalText(input.phone);
  const files = await freeFilesOf(tx, ctx, input.attachmentFileIds ?? []);
  const customer = await customerFor(tx, ctx, phone);
  const { settings } = await readShopSettings(tx.client, ctx.shop);
  const lead = await insertLead(tx, ctx.shop, {
    source: 'counter',
    state: 'opened',
    confidence: 'clean',
    title: leadTitle(customerName, items),
    arrivedAt: ctx.at,
    customerName,
    phone,
    customerId: customer?.id ?? null,
    message: null,
    neededBy,
    takenBy: ctx.by.id,
    note: optionalText(input.note),
    slaLimitHours: settings.leadSlaHours,
    items,
  });
  for (const file of files) {
    await attach(tx, ctx.shop, ctx.by, ctx.at, { file, ownerType: 'lead', ownerId: lead.code, role: 'reference' });
  }
  await auditChange(tx, ctx, {
    kind: 'lead_created',
    entityType: 'lead',
    entityId: lead.code,
    ref: lead.code,
    summary: `Lead ${lead.code} created`,
    before: null,
    after: {
      state: 'opened',
      source: 'counter',
      itemCount: items.length,
      items: items.map((item) => ({
        name: item.name,
        style: item.style,
        qty: item.qty,
        // Units of 0.0001 g, as every audited weight (shown in grams by the security log).
        approxWeightG: item.approxWeightUnits,
      })),
      customerId: customer?.code ?? null,
      attachmentFileIds: files.map((f) => f.code),
    },
  });
  // "Lead arrived / passed its SLA" (arrived) to staff and owner screens; EP-11 tells staff (lead_new).
  await emitLiveEvent(tx, ctx.shop, 'lead.alert', {
    entityId: lead.code,
    entityVersion: lead.version,
    at: ctx.at,
    payload: leadAlertPayload({ state: 'opened', source: 'counter', arrived: true }),
  });
  return { ok: true, id: lead.code };
};
