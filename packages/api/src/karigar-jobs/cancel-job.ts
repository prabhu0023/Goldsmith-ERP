/**
 * Cancel Job (EP-19-S11, decision 2a): owner or staff cancel a job the karigar has not accepted
 * yet. The pool lock is taken before the job (lock order: pool, then job, EP-18-S5). The gold the
 * pool issued to the job less its earlier returns, read here and never sent by the caller, goes back to the
 * pool in one `returned` entry with cause `job_cancelled`; a unique index allows one such entry
 * per job. The job update, the pool entry, the audit entry and the live events commit together.
 * While the shop's metal pool is switched off no pool entry is posted and nothing is returned.
 */
import { type contract, DomainError, JOB_MESSAGES, unitsToGrams } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { updateVersioned } from '../db/versioned.js';
import type { Handler } from '../pipeline/registry.js';
import { lockPool } from '../pool/lock-pool.js';
import { postPoolEntry } from '../pool/post-pool-entry.js';
import { poolEnabled } from '../pool/pool-switch.js';
import { assertJobVersion, emitJobChanged, loadJobForUpdate } from './job-store.js';

export const cancelJob: Handler<typeof contract.cancelJob> = async (tx, ctx, input) => {
  await lockPool(tx, ctx.shop);
  const job = await loadJobForUpdate(tx, ctx.shop, input.jobId);
  if (job.cancelled_at !== null) throw new DomainError(JOB_MESSAGES.alreadyCancelled);
  if (job.stopped) throw new DomainError(JOB_MESSAGES.stopped);
  if (job.status === 'handed_over') throw new DomainError(JOB_MESSAGES.cancelHandedOver);
  if (job.status !== 'sent') throw new DomainError(JOB_MESSAGES.cancelAccepted);
  assertJobVersion(job, input.version);
  const ledger = await tx.client.query<{ drawn_units: number; returned_units: number }>(
    `select coalesce(-sum(delta_units) filter (where kind = 'issued'), 0)::bigint as drawn_units,
            coalesce(sum(delta_units) filter (where kind = 'returned'), 0)::bigint as returned_units
       from pool_entries where shop_id = $1 and ref_type = 'job' and ref_id = $2`,
    [ctx.shop.shopId, job.code],
  );
  // Only gold the pool gave out goes back: a job sent while the pool was switched off drew none,
  // so cancelling it after the pool is turned on returns nothing.
  const usesPool = await poolEnabled(tx, ctx);
  const drawnUnits = Math.min(job.gold_issued_units, Number(ledger.rows[0].drawn_units));
  const returnedUnits = usesPool ? Math.max(0, drawnUnits - Number(ledger.rows[0].returned_units)) : 0;
  if (returnedUnits > 0) {
    await postPoolEntry(tx, ctx, {
      kind: 'returned',
      deltaUnits: returnedUnits,
      note: `Returned on cancelling job ${job.code}`,
      ref: { type: 'job', id: job.code },
      cause: 'job_cancelled',
    });
  }
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'karigar_jobs',
    id: job.id,
    expectedVersion: input.version,
    set: { cancelled_at: ctx.at },
  });
  await auditChange(tx, ctx, {
    kind: 'job_cancelled',
    entityId: job.code,
    ref: job.code,
    summary: usesPool ? `Job ${job.code} cancelled; ${unitsToGrams(returnedUnits)} g returned to the metal pool` : `Job ${job.code} cancelled`,
    reason: input.reason,
    before: { status: job.status, cancelledAt: null },
    after: { cancelledAt: ctx.at.toISOString(), returnedG: returnedUnits },
  });
  await emitJobChanged(tx, ctx, { code: job.code, karigarId: job.karigar_id, version: updated.version, status: job.status });
  return { ok: true };
};
