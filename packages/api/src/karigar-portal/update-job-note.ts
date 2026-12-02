/**
 * Update Job Note (EP-20-S10a): the karigar writes the bench note the desk reads on `readJob`, on
 * their own job (another karigar's answers not_found) that is not handed over or cancelled. The
 * note is trimmed and at most 500 characters (FU-EP20-01); an empty note clears it. The bench
 * photo is EP-09's attachment (owner job, role bench), not this operation. No live event: the
 * story names none, and "Karigar job status changed" would send every reader a status notice
 * (EP-11-S8); the desk sees the note on its next read of the job.
 */
import { type contract, DomainError, JOB_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { updateVersioned } from '../db/versioned.js';
import { assertJobVersion } from '../karigar-jobs/job-store.js';
import { loadJobInScope } from '../karigar-jobs/job-transitions.js';
import type { Handler } from '../pipeline/registry.js';

export const updateJobNote: Handler<typeof contract.updateJobNote> = async (tx, ctx, input) => {
  const job = await loadJobInScope(tx, ctx, input.jobId);
  assertJobVersion(job, input.version);
  if (job.cancelled_at !== null) throw new DomainError(JOB_MESSAGES.cancelled);
  if (job.status === 'handed_over') throw new DomainError(JOB_MESSAGES.handedOver);
  const benchNote = input.benchNote === '' ? null : input.benchNote;
  await updateVersioned(tx.client, ctx.shop, {
    table: 'karigar_jobs',
    id: job.id,
    expectedVersion: job.version,
    set: { bench_note: benchNote },
  });
  await auditChange(tx, ctx, {
    kind: 'job_note_updated',
    entityId: job.code,
    ref: job.code,
    summary: `Bench note on job ${job.code} updated`,
    before: { benchNote: job.bench_note },
    after: { benchNote },
  });
  return { ok: true };
};
