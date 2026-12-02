/**
 * Hand Over (EP-20-S6): a ready job goes to the showroom in a new parcel (BATCH-YYYY-NNN, stage 1,
 * open, verdict incomplete, no weighings), in one transaction with the job's move to handed_over,
 * the audit entries and the staff live event. A karigar hands over only their own job (another
 * karigar's answers not_found); staff and the owner may hand over for the karigar (user answer 3),
 * and the audit actor is whoever pressed. A create: the router's Idempotency-Key makes a repeat
 * answer the same parcel code.
 */
import { assertHandOver, type contract, DomainError, JOB_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { handOverJob, jobParcelResolution } from '../karigar-jobs/hand-over-job.js';
import { assertJobVersion } from '../karigar-jobs/job-store.js';
import { loadJobInScope } from '../karigar-jobs/job-transitions.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
export const handOver: Handler<typeof contract.handOver> = async (tx, ctx, input) => {
  const job = await loadJobInScope(tx, ctx, input.jobId);
  assertJobVersion(job, input.version);
  const path = assertHandOver(
    { status: job.status, stopped: job.stopped, cancelledAt: job.cancelled_at },
    await jobParcelResolution(tx, ctx, job.parcel_id),
  );
  // The reset of a sent-back parcel (EP-20-S7) is not built yet; until it is, such a job is told
  // to mark the job ready first, as any on_bench job.
  if (path === 'reset') throw new DomainError(JOB_MESSAGES.readyFirst);
  const code = await nextCode(tx.client, ctx.shop, { table: 'parcels', prefix: `BATCH-${ctx.at.getUTCFullYear()}` });
  await insertScoped(tx.client, ctx.shop, 'parcels', { code, karigar_id: job.karigar_id, job_id: job.id, arrived_at: ctx.at });
  await handOverJob(tx, ctx, { jobCode: job.code, parcelCode: code });
  await auditChange(tx, ctx, {
    kind: 'parcel_created',
    entityId: code,
    ref: job.code,
    summary: `Parcel ${code} made for job ${job.code}`,
    before: null,
    after: { stage: 1, status: 'open', verdict: 'incomplete', jobId: job.code },
  });
  await emitLiveEvent(tx, ctx.shop, 'parcel.handed_over', { entityId: code, entityVersion: 1, at: ctx.at });
  return { ok: true, id: code };
};
