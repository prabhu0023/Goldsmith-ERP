/**
 * Start working a lead (EP-28-S10): an `opened` lead moves to `being_worked`, taken at the server
 * time. A taker already recorded (the creator of a counter lead) is kept; otherwise the caller
 * takes it. The first taker
 * keeps it: there is no takeover (FU-EP28-06). The row is locked, so of two people starting the
 * same lead at once one takes it and the other gets the lead back showing who did. A lead that
 * still needs a glance is refused; any other state is returned unchanged, with no audit entry and
 * no event. The SLA timer is cancelled in the same transaction (EP-10-S6); `sla_breached_at`
 * stays as recorded.
 */
import { assertCanStartWorking, type contract, leadAlertPayload } from '@goldsmith/shared';
import { auditNoChange } from '../audit/audited-operation.js';
import { auditChange } from '../audit/audit-writer.js';
import { updateVersioned } from '../db/versioned.js';
import { leadSlaTimerAfterTransition } from '../jobs/handlers/lead-sla.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
import { loadLead } from './lead-store.js';
export const startWorkingLead: Handler<typeof contract.startWorkingLead> = async (tx, ctx, input) => {
  const lead = await loadLead(tx.client, ctx.shop, input.leadId, true);
  assertCanStartWorking(lead.state);
  if (lead.state !== 'opened') {
    auditNoChange(tx.client);
    return {
      ok: true,
      lead: {
        leadId: lead.code,
        state: lead.state,
        takenByName: lead.taken_by_name,
        takenAt: lead.taken_at?.toISOString() ?? null,
        version: lead.version,
      },
    };
  }
  const takenBy = lead.taken_by ?? ctx.by.id;
  const takenByName = lead.taken_by === null ? ctx.by.name : lead.taken_by_name;
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'leads',
    id: lead.id,
    expectedVersion: lead.version,
    set: { state: 'being_worked', taken_by: takenBy, taken_at: ctx.at },
  });
  await leadSlaTimerAfterTransition(tx.client, ctx.shop, { leadId: lead.id, state: 'being_worked' });
  await auditChange(tx, ctx, {
    kind: 'lead_work_started',
    entityType: 'lead',
    entityId: lead.code,
    ref: lead.code,
    summary: `Lead ${lead.code} being worked`,
    before: { state: 'opened' },
    after: { state: 'being_worked', takenBy: takenByName },
  });
  // The new state rides on "Lead arrived / passed its SLA" (G26), so other inboxes move the row.
  await emitLiveEvent(tx, ctx.shop, 'lead.alert', {
    entityId: lead.code,
    entityVersion: updated.version,
    at: ctx.at,
    payload: leadAlertPayload({ state: 'being_worked', source: lead.source }),
  });
  return {
    ok: true,
    lead: { leadId: lead.code, state: 'being_worked', takenByName, takenAt: ctx.at.toISOString(), version: updated.version },
  };
};
