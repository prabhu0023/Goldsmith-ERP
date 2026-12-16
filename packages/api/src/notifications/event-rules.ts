/**
 * Recipient rules (EP-11-S3 to S8): one rule per consumed outbox topic. A rule reads the event's
 * record, picks recipients among the shop's users that are not deactivated by role (EP-05), reads
 * the settings it needs now (S3 AC5), and calls createNotifications in the consumer's transaction.
 *
 *   - parcel.stopped: a mismatch (parcels.verdict) gives the owner a signature notice; with
 *     `problemId` (a problem code) it gives the owner a stopped notice naming the raiser and the
 *     note (S4).
 *   - edit.proposed: the owner, naming the proposer, tag and change; never the token (S5).
 *   - lead.alert with `{ phase: 'arrived' }`: every staff user, info group (S6 AC4). Without it the
 *     row is the passed-SLA half, which lead.sla_passed carries.
 *   - lead.sla_passed: staff first (with an escalation timer) or the owner only, from
 *     settings.late_lead_audience (S6, S7).
 *   - karigar_job.status_changed: the job's own karigar, staff and owner, never the actor (S8).
 *     `reason: 'overdue'` is skipped (the overdue notices cover it), as is `reason: 'cleared'`
 *     (EP-24: a cleared problem sends no notice); `reason: 'stopped'` gives the owner a stopped notice.
 *   - karigar_job.overdue: staff and owner (late group).
 *   - notify.karigar_job_overdue_reminder: that job's karigar, once per job per day (S8 AC2).
 *
 * A karigar is reached only through the job in the event (karigarUserIdOf), so a karigar never
 * hears about another karigar's job, a lead, a customer or stock (S3 AC2, AC3).
 */
import { EDIT_FIELD_WORDS, type EditableField, jobOverdueDays, type JobStatus, type RoleId, shopDate, unitsToGrams } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import { scheduleJob } from '../jobs/job-store.js';
import { karigarUserIdOf } from '../live/audience-lookup.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { createNotifications } from './notification-store.js';

type Queryable = pg.Pool | pg.PoolClient;

/** One committed outbox row, as the consumer hands it to a rule. */
export interface ConsumedEvent {
  /** outbox_events.id: the notices' source key. */
  id: string;
  topic: string;
  payload: Record<string, unknown>;
  /** The human code of the record, when the row is a live event. */
  entityId: string | null;
}

export interface RuleCtx {
  shop: ShopContext;
  /** Server time when the event is processed. */
  now: Date;
  log: (message: string, detail?: unknown) => void;
}

export type EventRule = (tx: Tx, event: ConsumedEvent, ctx: RuleCtx) => Promise<void>;

export const LEAD_ESCALATION_JOB = 'lead-escalation';
export const LEAD_ESCALATION_MAX_ATTEMPTS = 3;
const RUNNING_LEAD_STATES = ['needs_glance', 'opened'];

/** The users of these roles that are not deactivated, in a fixed order. */
export async function usersWithRoles(client: Queryable, shop: ShopContext, roles: readonly RoleId[]): Promise<string[]> {
  const { rows } = await client.query<{ id: string }>(
    `select id from users where shop_id = $1 and role = any($2::text[]) and status <> 'deactivated' order by id`,
    [shop.shopId, roles],
  );
  return rows.map((r) => r.id);
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const without = (ids: readonly string[], actor: string | null): string[] => ids.filter((id) => id !== actor);
const sourceName = (topic: string): string => SOURCE_NAMES[topic] ?? topic;

const SOURCE_NAMES: Record<string, string> = {
  'parcel.stopped': 'Parcel stopped (mismatch or raised problem)',
  'edit.proposed': 'Edit proposed / token sent',
  'lead.alert': 'Lead arrived / passed its SLA',
  'lead.sla_passed': 'Lead arrived / passed its SLA',
  'karigar_job.status_changed': 'Karigar job status changed',
  'karigar_job.overdue': 'Job passed its agreed date',
  'notify.karigar_job_overdue_reminder': 'Job passed its agreed date',
};

const parcelStopped: EventRule = async (tx, event, { shop, now, log }) => {
  const code = event.entityId;
  if (code === null) return;
  const { rows } = await tx.client.query<{ id: string; verdict: string; gap_net_units: string | null; karigar_name: string }>(
    `select p.id, p.verdict, p.gap_net_units, k.name as karigar_name
       from parcels p join karigars k on k.shop_id = p.shop_id and k.id = p.karigar_id
      where p.shop_id = $1 and p.code = $2`,
    [shop.shopId, code],
  );
  const parcel = rows[0];
  if (!parcel) return log('[notify] parcel.stopped for an unknown parcel; skipped', { parcel: code });
  const owners = await usersWithRoles(tx.client, shop, ['owner']);
  const base = { sourceKey: event.id, sourceEventName: sourceName(event.topic), entityType: 'parcel', entityId: code, at: now };
  const problemCode = text(event.payload.problemId);
  if (problemCode !== null) {
    const problem = await tx.client.query<{ text: string | null; raised_by_name: string | null }>(
      'select text, raised_by_name from problems where shop_id = $1 and code = $2 and parcel_id = $3',
      [shop.shopId, problemCode, parcel.id],
    );
    const p = problem.rows[0];
    if (!p) return log('[notify] parcel.stopped names an unknown problem; skipped', { parcel: code, problem: problemCode });
    await createNotifications(tx, shop, {
      ...base,
      kind: 'parcel_problem',
      variables: { batchId: code, raisedByName: p.raised_by_name ?? 'Someone', note: p.text ?? '' },
      recipients: owners,
    });
    return;
  }
  if (parcel.verdict !== 'mismatch' || parcel.gap_net_units === null) {
    return log('[notify] parcel.stopped without a mismatch or a problem; skipped', { parcel: code });
  }
  const gap = Number(parcel.gap_net_units);
  const net = await tx.client.query<{ net: string | null }>(
    'select sum(gross_units - stone_units) as net from parcel_weighings where shop_id = $1 and parcel_id = $2',
    [shop.shopId, parcel.id],
  );
  const actual = Number(net.rows[0]?.net ?? 0);
  await createNotifications(tx, shop, {
    ...base,
    kind: 'parcel_mismatch',
    variables: { batchId: code, karigarName: parcel.karigar_name, shortMg: Math.abs(gap), actualG: actual, expectedG: actual - gap },
    recipients: owners,
  });
};


const editProposed: EventRule = async (tx, event, { shop, now, log }) => {
  const code = event.entityId;
  if (code === null) return;
  // EP-25 emits edit.proposed again on agree, refuse and void; only the proposal itself is a notice.
  const status = event.payload.status;
  if (status !== undefined && status !== null && status !== 'proposed') return;
  // edit_tokens is never read: no token reaches a notification (S5 AC3).
  const { rows } = await tx.client.query<{
    field: string;
    before_units: string | null;
    after_units: string | null;
    before_text: string | null;
    after_text: string | null;
    before_count: number | null;
    after_count: number | null;
    proposed_by_name: string | null;
    tag_no: string;
  }>(
    `select e.field, e.before_units, e.after_units, e.before_text, e.after_text, e.before_count, e.after_count,
            e.proposed_by_name, p.tag_no
       from piece_edits e join pieces p on p.shop_id = e.shop_id and p.id = e.piece_id
      where e.shop_id = $1 and e.code = $2`,
    [shop.shopId, code],
  );
  const edit = rows[0];
  if (!edit) return log('[notify] edit.proposed for an unknown edit; skipped', { edit: code });
  const shown = (units: string | null, count: number | null, value: string | null) =>
    units !== null ? `${unitsToGrams(Number(units))} g` : count !== null ? String(count) : (value ?? '');
  await createNotifications(tx, shop, {
    sourceKey: event.id,
    sourceEventName: sourceName(event.topic),
    kind: 'edit_proposed',
    entityType: 'piece_edit',
    entityId: code,
    variables: {
      proposerName: edit.proposed_by_name ?? 'Staff',
      field: EDIT_FIELD_WORDS[edit.field as EditableField] ?? edit.field,
      tagNo: edit.tag_no,
      before: shown(edit.before_units, edit.before_count, edit.before_text),
      after: shown(edit.after_units, edit.after_count, edit.after_text),
    },
    recipients: without(await usersWithRoles(tx.client, shop, ['owner']), text(event.payload.actorUserId)),
    at: now,
  });
};

interface LeadRow {
  id: string;
  code: string;
  title: string | null;
  customer_name: string | null;
}

async function leadByCode(client: Queryable, shop: ShopContext, code: string): Promise<LeadRow | undefined> {
  const { rows } = await client.query<LeadRow>('select id, code, title, customer_name from leads where shop_id = $1 and code = $2', [
    shop.shopId,
    code,
  ]);
  return rows[0];
}

/** The late-lead notice's variables; customer names reach only staff and owner (no karigar rule uses it). */
export async function lateLeadVariables(client: Queryable, shop: ShopContext, lead: LeadRow) {
  const { rows } = await client.query<{ lead_sla_hours: number }>('select lead_sla_hours from settings where shop_id = $1', [
    shop.shopId,
  ]);
  return { leadTitle: lead.title ?? lead.customer_name ?? lead.code, leadId: lead.code, slaHours: rows[0]?.lead_sla_hours ?? 0 };
}

const leadAlert: EventRule = async (tx, event, { shop, now }) => {
  if (event.payload.phase !== 'arrived' || event.entityId === null) return;
  const lead = await leadByCode(tx.client, shop, event.entityId);
  if (!lead) return;
  await createNotifications(tx, shop, {
    sourceKey: event.id,
    sourceEventName: sourceName(event.topic),
    kind: 'lead_new',
    entityType: 'lead',
    entityId: lead.code,
    variables: { leadTitle: lead.title ?? lead.customer_name ?? lead.code, leadId: lead.code },
    recipients: await usersWithRoles(tx.client, shop, ['staff']),
    at: now,
  });
};

const leadSlaPassed: EventRule = async (tx, event, { shop, now, log }) => {
  const code = text(event.payload.leadId);
  const lead = code === null ? undefined : await leadByCode(tx.client, shop, code);
  if (!lead) return log('[notify] lead.sla_passed for an unknown lead; skipped', { lead: code });
  const { rows } = await tx.client.query<{ late_lead_audience: string; lead_escalation_minutes: number }>(
    'select late_lead_audience, lead_escalation_minutes from settings where shop_id = $1',
    [shop.shopId],
  );
  const settings = rows[0];
  const staffFirst = settings?.late_lead_audience === 'staff_then_owner';
  await createNotifications(tx, shop, {
    sourceKey: event.id,
    sourceEventName: sourceName(event.topic),
    kind: 'lead_late',
    entityType: 'lead',
    entityId: lead.code,
    variables: await lateLeadVariables(tx.client, shop, lead),
    recipients: await usersWithRoles(tx.client, shop, [staffFirst ? 'staff' : 'owner']),
    at: now,
  });
  if (!staffFirst) return;
  // The escalation timer (S7): the wait is read now, when it is scheduled.
  const escalateAt = new Date(now.getTime() + settings.lead_escalation_minutes * 60_000);
  const inserted = await tx.client.query(
    `insert into lead_escalations (shop_id, lead_id, source_key, escalate_at, created_at)
     values ($1, $2, $3, $4, $5) on conflict (shop_id, lead_id) do nothing returning id`,
    [shop.shopId, lead.id, event.id, escalateAt, now],
  );
  if (inserted.rows.length === 0) return;
  await scheduleJob(tx.client, shop, {
    jobName: LEAD_ESCALATION_JOB,
    runKey: lead.id,
    dueAt: escalateAt,
    maxAttempts: LEAD_ESCALATION_MAX_ATTEMPTS,
    now,
    payload: { leadId: lead.id },
    idempotencyKey: `${lead.code}:escalate`,
  });
};

interface JobRow {
  id: string;
  code: string;
  title: string | null;
  status: JobStatus;
  due_date: Date | null;
  confirmed_date: Date | null;
  karigar_id: string;
  karigar_code: string;
  karigar_name: string;
}

async function jobByCode(client: Queryable, shop: ShopContext, code: string): Promise<JobRow | undefined> {
  const { rows } = await client.query<JobRow>(
    `select j.id, j.code, j.title, j.status, j.due_date, j.confirmed_date, j.karigar_id,
            k.code as karigar_code, k.name as karigar_name
       from karigar_jobs j join karigars k on k.shop_id = j.shop_id and k.id = j.karigar_id
      where j.shop_id = $1 and j.code = $2`,
    [shop.shopId, code],
  );
  return rows[0];
}

const STATUS_WORDS: Record<JobStatus, string> = {
  sent: 'sent',
  accepted: 'accepted',
  on_bench: 'on the bench',
  ready: 'ready',
  handed_over: 'handed over',
};

const overdueDaysOf = (job: JobRow, now: Date): number => {
  const due = job.due_date?.getTime() ?? job.confirmed_date?.getTime();
  if (due === undefined) return 0;
  return jobOverdueDays({ status: job.status, dueDate: due, confirmedDate: job.confirmed_date?.getTime() ?? null }, now.getTime());
};

const jobStatusChanged: EventRule = async (tx, event, { shop, now }) => {
  const reason = text(event.payload.reason);
  // A cleared problem (EP-24-S12) sends no notice; the job unfreezes live.
  if (reason === 'overdue' || reason === 'cleared' || event.entityId === null) return;
  const job = await jobByCode(tx.client, shop, event.entityId);
  if (!job) return;
  const actor = text(event.payload.actorUserId);
  const base = { sourceKey: event.id, sourceEventName: sourceName(event.topic), entityType: 'karigar_job', entityId: job.code, at: now };
  if (reason === 'stopped') {
    const problemCode = text(event.payload.problemId);
    const problem =
      problemCode === null
        ? undefined
        : (
            await tx.client.query<{ text: string | null }>('select text from problems where shop_id = $1 and code = $2 and job_id = $3', [
              shop.shopId,
              problemCode,
              job.id,
            ])
          ).rows[0];
    await createNotifications(tx, shop, {
      ...base,
      kind: 'job_stopped',
      variables: { karigarName: job.karigar_name, jobId: job.code, note: problem?.text ?? '' },
      recipients: without(await usersWithRoles(tx.client, shop, ['owner']), actor),
    });
    return;
  }
  const karigarUser = await karigarUserIdOf(tx.client, shop, job.karigar_id);
  const desk = await usersWithRoles(tx.client, shop, ['staff', 'owner']);
  // Karigar-safe variables only (S8 AC4): the same notice goes to the karigar and the desk.
  await createNotifications(tx, shop, {
    ...base,
    kind: 'job_status_changed',
    variables: { jobId: job.code, pieceName: job.title ?? job.code, status: STATUS_WORDS[job.status] ?? job.status },
    recipients: without([...(karigarUser === null ? [] : [karigarUser]), ...desk], actor),
  });
};

const jobOverdue: EventRule = async (tx, event, { shop, now }) => {
  const code = text(event.payload.jobId);
  const job = code === null ? undefined : await jobByCode(tx.client, shop, code);
  if (!job) return;
  await createNotifications(tx, shop, {
    sourceKey: event.id,
    sourceEventName: sourceName(event.topic),
    kind: 'job_overdue',
    entityType: 'karigar_job',
    entityId: job.code,
    variables: { karigarName: job.karigar_name, jobId: job.code, overdueDays: overdueDaysOf(job, now) },
    recipients: await usersWithRoles(tx.client, shop, ['staff', 'owner']),
    at: now,
  });
};

const jobOverdueReminder: EventRule = async (tx, event, { shop, now }) => {
  const code = text(event.payload.jobId);
  const job = code === null ? undefined : await jobByCode(tx.client, shop, code);
  if (!job) return;
  const karigarUser = await karigarUserIdOf(tx.client, shop, job.karigar_id);
  if (karigarUser === null) return;
  const agreed = job.confirmed_date ?? job.due_date;
  const days = typeof event.payload.overdueDays === 'number' ? event.payload.overdueDays : overdueDaysOf(job, now);
  await createNotifications(tx, shop, {
    sourceKey: event.id,
    sourceEventName: sourceName(event.topic),
    kind: 'job_overdue_reminder',
    entityType: 'karigar_job',
    entityId: job.code,
    variables: {
      jobId: job.code,
      pieceName: job.title ?? job.code,
      dueDate: agreed === null ? '' : shopDate(agreed.getTime()),
      overdueDays: days,
    },
    recipients: [karigarUser],
    at: now,
  });
};

/** The production rules, keyed by outbox topic (S3 AC1). */
export const EVENT_RULES: Readonly<Record<string, EventRule>> = {
  'parcel.stopped': parcelStopped,
  'edit.proposed': editProposed,
  'lead.alert': leadAlert,
  'lead.sla_passed': leadSlaPassed,
  'karigar_job.status_changed': jobStatusChanged,
  'karigar_job.overdue': jobOverdue,
  'notify.karigar_job_overdue_reminder': jobOverdueReminder,
};

/**
 * Outbox topics the notification engine does not act on: they are marked handled without a log
 * line. Any other topic with no rule is logged and ignored (S3 AC1).
 */
export const NOT_NOTIFIED_TOPICS: ReadonlySet<string> = new Set([
  'piece.billed',
  'approval.moved',
  'edit.applied',
  'parcel.handed_over',
  'tag.saved',
  'metal_pool.changed',
  'user.access_changed',
  'user.list_changed',
  'notification.changed',
  'parcel.released',
  'piece.scrapped',
  'problem.raised',
  'problem.cleared',
  'parcel.problem_cleared',
  'scrap.requested',
  'scrap.declined',
  'set.changed',
  'wishes.run_requested',
  'ops.backup_failed',
]);

export { RUNNING_LEAD_STATES };
