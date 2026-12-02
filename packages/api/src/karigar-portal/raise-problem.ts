/**
 * Raise a Problem on a job (EP-20-S8): the problem (PR-NNN, open) is stored and the job stopped in
 * one transaction with the audit entry, and "Karigar job status changed" carries
 * `{ reason: 'stopped', problemId }` so the owner gets the EP-11-S4 stopped notice. A karigar
 * raises only on their own job (another karigar's answers not_found); a cancelled or handed-over
 * job is refused. No version input: the job row lock orders a stop against a hand-over, and a
 * hand-over committed first is not undone. Clearing the problem is the owner's (EP-24).
 */
import { type contract, DomainError, JOB_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { updateVersioned } from '../db/versioned.js';
import { emitJobChanged } from '../karigar-jobs/job-store.js';
import { loadJobInScope } from '../karigar-jobs/job-transitions.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';

/** The fewest characters a problem's text may have once trimmed (S8 AC2). */
const MIN_TEXT = 3;

export const raiseProblem: Handler<typeof contract.raiseProblem> = async (tx, ctx, input) => {
  const text = input.text.trim();
  if (text.length < MIN_TEXT) throw new ValidationError('text', 'Say what is wrong.');
  const job = await loadJobInScope(tx, ctx, input.targetId);
  if (job.cancelled_at !== null) throw new DomainError(JOB_MESSAGES.cancelled);
  if (job.status === 'handed_over') throw new DomainError(JOB_MESSAGES.handedOver);
  const code = await nextCode(tx.client, ctx.shop, { table: 'problems', prefix: 'PR' });
  await insertScoped(tx.client, ctx.shop, 'problems', {
    code,
    target_kind: 'job',
    job_id: job.id,
    text,
    raised_by_name: ctx.by.name,
    raised_by_role: ctx.by.role,
    raised_at: ctx.at,
    status: 'open',
  });
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'karigar_jobs',
    id: job.id,
    expectedVersion: job.version,
    set: { stopped: true },
  });
  await auditChange(tx, ctx, {
    kind: 'problem_raised',
    entityId: code,
    ref: job.code,
    summary: `Problem ${code} raised on job ${job.code}`,
    before: null,
    after: { targetKind: 'job', targetId: job.code, text, stopped: true },
  });
  await emitJobChanged(tx, ctx, {
    code: job.code,
    karigarId: job.karigar_id,
    version: updated.version,
    status: job.status,
    payload: { reason: 'stopped', problemId: code },
  });
  return { ok: true, id: code };
};
