/**
 * Accept, start and mark ready (EP-19-S6). Each move follows the state order, refuses a stopped
 * or cancelled job, checks the version the caller read and writes its audit entry and live event
 * in the same transaction. Staff or the owner may record a step for the karigar (decision 3b); a
 * karigar moves only their own job, and another karigar's job answers not_found. The audit actor
 * is whoever pressed the button.
 */
import {
  type AuditAction,
  assertTransition,
  type contract,
  JOB_MESSAGES,
  type JobStatus,
  shopDate,
  shopDateTime,
} from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { callerKarigarId } from '../auth/karigar-scope.js';
import { updateVersioned } from '../db/versioned.js';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
import { assertJobVersion, emitJobChanged, type LockedJob, loadJobForUpdate } from './job-store.js';

/** The job, locked; a karigar caller gets not_found for a job that is not theirs. */
export async function loadJobInScope(tx: Tx, ctx: OperationCtx, code: string): Promise<LockedJob> {
  const job = await loadJobForUpdate(tx, ctx.shop, code);
  if (ctx.by.role === 'karigar') {
    const own = await callerKarigarId(tx, ctx);
    if (own === null || own !== job.karigar_id) throw new NotFoundError('Job', code);
  }
  return job;
}

interface Move {
  to: Exclude<JobStatus, 'sent'>;
  kind: AuditAction;
  label: string;
  confirmedDate?: string;
  benchNote?: string;
}

async function moveJob(tx: Tx, ctx: OperationCtx, input: { jobId: string; version: number }, move: Move): Promise<void> {
  const job = await loadJobInScope(tx, ctx, input.jobId);
  assertJobVersion(job, input.version);
  assertTransition({ status: job.status, stopped: job.stopped, cancelledAt: job.cancelled_at }, move.to);
  const set: Record<string, unknown> = { status: move.to };
  const before: Record<string, unknown> = { status: job.status };
  const after: Record<string, unknown> = { status: move.to };
  if (move.confirmedDate !== undefined) {
    set.confirmed_date = new Date(shopDateTime(move.confirmedDate, 0, 0));
    before.confirmedDate = job.confirmed_date === null ? null : shopDate(job.confirmed_date.getTime());
    after.confirmedDate = move.confirmedDate;
  }
  if (move.benchNote) {
    set.bench_note = move.benchNote;
    before.benchNote = job.bench_note;
    after.benchNote = move.benchNote;
  }
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'karigar_jobs',
    id: job.id,
    expectedVersion: input.version,
    set,
  });
  await auditChange(tx, ctx, {
    kind: move.kind,
    entityId: job.code,
    ref: job.code,
    summary: `Job ${job.code} ${move.label}`,
    before,
    after,
  });
  await emitJobChanged(tx, ctx, { code: job.code, karigarId: job.karigar_id, version: updated.version, status: move.to });
}

export const acceptJob: Handler<typeof contract.acceptJob> = async (tx, ctx, input) => {
  if (input.confirmedDate < shopDate(ctx.at.getTime())) throw new ValidationError('confirmedDate', JOB_MESSAGES.confirmedDatePast);
  await moveJob(tx, ctx, input, { to: 'accepted', kind: 'job_accepted', label: 'accepted', confirmedDate: input.confirmedDate });
  return { ok: true };
};

export const startJob: Handler<typeof contract.startJob> = async (tx, ctx, input) => {
  await moveJob(tx, ctx, input, { to: 'on_bench', kind: 'job_started', label: 'on the bench', benchNote: input.benchNote });
  return { ok: true };
};

export const markJobReady: Handler<typeof contract.markJobReady> = async (tx, ctx, input) => {
  await moveJob(tx, ctx, input, { to: 'ready', kind: 'job_marked_ready', label: 'ready', benchNote: input.benchNote });
  return { ok: true };
};
