/**
 * Mark Lead Lost (EP-03-S12): the reference service function. Every feature epic copies this
 * pattern:
 *   - the input is already validated against the shared contract (`contract.markLeadLost`);
 *   - actor, time and shop come from `ctx`, set by the server, never from the request body;
 *   - the record is found by its human code within `ctx.shop` (missing -> not_found);
 *   - the domain rule comes from `@goldsmith/shared` (refusal -> rule_refused);
 *   - the write goes through `updateVersioned` (a concurrent change -> conflict);
 *   - everything runs in the one transaction `tx` the pipeline opened for this request;
 *   - the change is audited with `auditChange` in that transaction (EP-06-S2).
 * EP-28-S11: the reason is trimmed and required, and kept in `lost_reason`; the row is locked first,
 * so of two parallel calls one loses the lead and the other finds it lost and gets it back
 * unchanged with no second entry; the SLA timer is cancelled and "Lead arrived / passed
 * its SLA" carries the new state to other inboxes. The prototype's hold release is not ported:
 * v1 has no holds, so no piece row is read or written.
 */
import { assertCanMarkLost, type contract, DomainError, LEAD_MESSAGES, LEAD_ROUTE_MESSAGES, leadAlertPayload, type LeadSource, type LeadState } from '@goldsmith/shared';
import { auditNoChange } from '../audit/audited-operation.js';
import { auditChange } from '../audit/audit-writer.js';
import { updateVersioned } from '../db/versioned.js';
import { leadSlaTimerAfterTransition } from '../jobs/handlers/lead-sla.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
export const markLeadLost: Handler<typeof contract.markLeadLost> = async (tx, ctx, input) =>
  closeLeadAsLost(tx, ctx, { leadId: input.leadId, reason: input.reason, kind: 'lead_lost' });
/**
 * Close a lead as lost: Mark lost (`lead_lost`, the caller's reason) and EP-29-S10 Not an order
 * (`lead_not_an_order`, reason "Not an order") share the row lock, the converted refusal, the
 * no-change answer for a lead already lost, the version check, the timer cancel and the live event.
 */
export async function closeLeadAsLost(
  tx: Tx,
  ctx: OperationCtx,
  close: { leadId: string; reason: string | undefined; kind: 'lead_lost' | 'lead_not_an_order' },
): Promise<{ ok: true }> {
  const { rows } = await tx.client.query<{ id: string; state: LeadState; source: LeadSource; version: number }>(
    'select id, state, source, version from leads where shop_id = $1 and code = $2 for update',
    [ctx.shop.shopId, close.leadId],
  );
  const lead = rows[0];
  if (!lead) throw new NotFoundError('Lead', close.leadId);
  assertCanMarkLost(lead.state);
  const reason = close.reason?.trim() ?? '';
  if (reason === '') throw new DomainError(LEAD_MESSAGES.reasonRequired);
  if (lead.state === 'lost') {
    auditNoChange(tx.client);
    return { ok: true };
  }
  // A sale is final (no reversal): a lead with a stock-out stays.
  const sale = await tx.client.query('select 1 from stock_outs where shop_id = $1 and lead_id = $2 limit 1', [ctx.shop.shopId, lead.id]);
  if (sale.rows.length > 0) throw new DomainError(LEAD_ROUTE_MESSAGES.hasSale);
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'leads',
    id: lead.id,
    expectedVersion: lead.version,
    set: { state: 'lost', lost_reason: reason },
  });
  await auditChange(tx, ctx, {
    kind: close.kind,
    entityType: 'lead',
    entityId: close.leadId,
    ref: close.leadId,
    summary: close.kind === 'lead_lost' ? `Lead ${close.leadId} marked lost` : `Lead ${close.leadId} closed: not an order`,
    reason,
    before: { state: lead.state },
    after: { state: 'lost' },
  });
  await leadSlaTimerAfterTransition(tx.client, ctx.shop, { leadId: lead.id, state: 'lost' });
  await emitLiveEvent(tx, ctx.shop, 'lead.alert', {
    entityId: close.leadId,
    entityVersion: updated.version,
    at: ctx.at,
    payload: leadAlertPayload({ state: 'lost', source: lead.source }),
  });
  return { ok: true };
}
