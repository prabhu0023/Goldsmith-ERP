/**
 * Hand over a job with its parcel (EP-19-S6). Internal: no contract operation. The EP-20
 * `handOver` operation (karigar-portal/hand-over.ts) calls it inside its own transaction after it
 * has made the parcel; a test caller also does. The hand-over rules are `assertHandOver`: a ready
 * job, or an on_bench or ready job whose parcel the owner sent back; never a stopped or cancelled one.
 */
import { assertHandOver } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { isInTransaction } from '../db/transaction.js';
import { updateVersioned } from '../db/versioned.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { emitJobChanged, loadJobForUpdate } from './job-store.js';
export interface HandOverInput {
  jobCode: string;
  /** The parcel the job arrives in (BATCH-2026-099 style). */
  parcelCode: string;
}
/** The resolution of the parcel the job was last handed over in, or null when it has none. */
export async function jobParcelResolution(tx: Tx, ctx: OperationCtx, parcelId: string | null): Promise<string | null> {
  if (parcelId === null) return null;
  const { rows } = await tx.client.query<{ resolution: string | null }>(
    'select resolution from parcels where shop_id = $1 and id = $2',
    [ctx.shop.shopId, parcelId],
  );
  return rows[0]?.resolution ?? null;
}
export async function handOverJob(tx: Tx, ctx: OperationCtx, input: HandOverInput): Promise<{ version: number }> {
  if (!isInTransaction(tx.client)) throw new Error('handOverJob must run inside a transaction');
  const job = await loadJobForUpdate(tx, ctx.shop, input.jobCode);
  assertHandOver(
    { status: job.status, stopped: job.stopped, cancelledAt: job.cancelled_at },
    await jobParcelResolution(tx, ctx, job.parcel_id),
  );
  const parcel = await tx.client.query<{ id: string }>('select id from parcels where shop_id = $1 and code = $2', [
    ctx.shop.shopId,
    input.parcelCode,
  ]);
  if (!parcel.rows[0]) throw new NotFoundError('Parcel', input.parcelCode);
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'karigar_jobs',
    id: job.id,
    expectedVersion: job.version,
    set: { status: 'handed_over', parcel_id: parcel.rows[0].id, handed_over_at: ctx.at },
  });
  await auditChange(tx, ctx, {
    kind: 'job_handed_over',
    entityId: job.code,
    ref: input.parcelCode,
    summary: `Job ${job.code} handed over in parcel ${input.parcelCode}`,
    before: { status: job.status },
    after: { status: 'handed_over', parcelId: input.parcelCode },
  });
  await emitJobChanged(tx, ctx, { code: job.code, karigarId: job.karigar_id, version: updated.version, status: 'handed_over' });
  return { version: updated.version };
}
