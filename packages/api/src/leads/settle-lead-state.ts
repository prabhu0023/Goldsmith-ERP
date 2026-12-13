/**
 * The lead state function (EP-30-S2): every route change (a link, an unlink, a make send) calls it
 * inside its own transaction, under the lead row lock the caller holds, with the lead as it read
 * it. It counts the lines, the routed lines and the lines sold for the lead, asks the shared
 * `settledLeadState` (`settledStockLeadState` for a stock lead) for the state,
 * and when the state changes writes the lead through `updateVersioned` (so a lead that moved since
 * it was read raises StaleWriteError and the caller's transaction, line write included, rolls back),
 * cancels the SLA timer on the move out of `opened`, and emits `lead.alert`. It writes and emits
 * nothing when the state is unchanged. The caller writes the audit entry with `auditLineRoute`.
 */
import { type AuditAction, isStockLead, type LeadState, leadAlertPayload, settledLeadState, settledStockLeadState } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { StaleWriteError, updateVersioned } from '../db/versioned.js';
import { leadSlaTimerAfterTransition } from '../jobs/handlers/lead-sla.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { type LeadRow, leadRouteFacts } from './lead-store.js';
export interface SettledLead {
  state: LeadState;
  version: number;
  routedCount: number;
  lineCount: number;
  /** The state the lead had before this call. */
  previous: LeadState;
}
export async function settleLeadState(tx: Tx, ctx: OperationCtx, lead: LeadRow): Promise<SettledLead> {
  const facts = await leadRouteFacts(tx.client, ctx.shop, lead.id);
  const counts = { lines: facts.lines, routed: facts.routed };
  // A stock lead (stock lines, no make line) converts on sales; any other lead keeps the routed-lines rule.
  const stockLead = isStockLead([...(facts.stockLines > 0 ? ['stock' as const] : []), ...(facts.makeLines > 0 ? ['make' as const] : [])]);
  const state = stockLead ? settledStockLeadState(lead.state, facts.soldLines, facts.lines) : settledLeadState(lead.state, counts.routed, counts.lines);
  const base = { routedCount: counts.routed, lineCount: counts.lines, previous: lead.state };
  if (state === lead.state) {
    // Unchanged state: no write, but a lead that moved since it was read still refuses the route.
    const current = await tx.client.query('select 1 from leads where shop_id = $1 and id = $2 and version = $3', [
      ctx.shop.shopId,
      lead.id,
      lead.version,
    ]);
    if (current.rows.length === 0) throw new StaleWriteError('Lead', lead.id, lead.version);
    return { ...base, state, version: lead.version };
  }
  const leavingOpened = lead.state === 'opened';
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'leads',
    id: lead.id,
    expectedVersion: lead.version,
    set: leavingOpened ? { state, taken_by: lead.taken_by ?? ctx.by.id, taken_at: ctx.at } : { state },
  });
  await leadSlaTimerAfterTransition(tx.client, ctx.shop, { leadId: lead.id, state });
  await emitLiveEvent(tx, ctx.shop, 'lead.alert', {
    entityId: lead.code,
    entityVersion: updated.version,
    at: ctx.at,
    payload: leadAlertPayload({ state, source: lead.source }),
  });
  return { ...base, state, version: updated.version };
}
/**
 * The audit entry of a route change (EP-30-S9): one entry on the operation's transaction, with the
 * lead code as the entity, the line number in `detail`, the tag or job code as the reference, and
 * the lead state before and after always recorded (so a change of piece or job alone still shows
 * the state). `before` and `after` hold ids as codes, never a customer name or phone.
 */
export async function auditLineRoute(
  tx: Tx,
  ctx: OperationCtx,
  entry: {
    kind: AuditAction;
    leadCode: string;
    lineNo: number;
    ref: string;
    summary: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  },
): Promise<void> {
  await appendAudit(tx.client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: entry.kind,
    entityType: 'lead',
    entityId: entry.leadCode,
    ref: entry.ref,
    summary: entry.summary,
    detail: JSON.stringify({ lineNo: entry.lineNo }),
    before: entry.before,
    after: entry.after,
  });
}
