/**
 * Late-lead escalation (EP-11-S7). When staff are told first (late_lead_audience
 * 'staff_then_owner'), the lead.sla_passed rule stores a lead_escalations row and schedules this
 * delayed job for escalate_at (lead_escalation_minutes after the staff notice, read when it was
 * scheduled), with the idempotency key '<lead code>:escalate'. When it runs it locks the lead and
 * checks its state in the job's transaction: still needs_glance or opened, and not yet escalated,
 * gives the owner one late notice per channel and sets escalated; otherwise it does nothing (S7
 * AC2). A scheduler that was down runs it once on catch-up (EP-10-S11).
 */
import type { JobDefinition } from '../jobs/job-definition.js';
import { LEAD_ESCALATION_JOB, LEAD_ESCALATION_MAX_ATTEMPTS, lateLeadVariables, RUNNING_LEAD_STATES, usersWithRoles } from './event-rules.js';
import { createNotifications } from './notification-store.js';

export const leadEscalationJob: JobDefinition = {
  name: LEAD_ESCALATION_JOB,
  label: 'escalation job',
  schedule: { kind: 'delay' },
  maxAttempts: LEAD_ESCALATION_MAX_ATTEMPTS,
  async handler(tx, ctx) {
    const leadId = typeof ctx.payload.leadId === 'string' ? ctx.payload.leadId : null;
    if (leadId === null) return;
    const { rows } = await tx.client.query<{ id: string; code: string; title: string | null; customer_name: string | null; state: string }>(
      'select id, code, title, customer_name, state from leads where shop_id = $1 and id = $2 for update',
      [ctx.shop.shopId, leadId],
    );
    const lead = rows[0];
    if (!lead || !RUNNING_LEAD_STATES.includes(lead.state)) return;
    const timer = await tx.client.query<{ id: string }>(
      'select id from lead_escalations where shop_id = $1 and lead_id = $2 and not escalated for update',
      [ctx.shop.shopId, lead.id],
    );
    if (timer.rows.length === 0) return;
    await createNotifications(tx, ctx.shop, {
      sourceKey: `escalate:${lead.id}`,
      sourceEventName: 'Lead escalated to the owner',
      kind: 'lead_late',
      entityType: 'lead',
      entityId: lead.code,
      variables: await lateLeadVariables(tx.client, ctx.shop, lead),
      recipients: await usersWithRoles(tx.client, ctx.shop, ['owner']),
      at: ctx.now,
    });
    await tx.client.query('update lead_escalations set escalated = true where shop_id = $1 and id = $2', [
      ctx.shop.shopId,
      timer.rows[0].id,
    ]);
  },
};
