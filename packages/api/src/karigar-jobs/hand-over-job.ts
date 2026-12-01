/**
 * Hand over a job with its parcel (EP-19-S6). Internal: no contract operation. The hand-over of
 * EP-20 / EP-21, which creates the parcel, calls it inside its own transaction; until then a test
 * caller does. A job must be ready, not stopped and not cancelled.
 */
import { assertTransition } from '@goldsmith/shared';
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

export async function handOverJob(tx: Tx, ctx: OperationCtx, input: HandOverInput): Promise<{ version: number }> {
  if (!isInTransaction(tx.client)) throw new Error('handOverJob must run inside a transaction');
  const job = await loadJobForUpdate(tx, ctx.shop, input.jobCode);
  assertTransition({ status: job.status, stopped: job.stopped, cancelledAt: job.cancelled_at }, 'handed_over');
  const parcel = await tx.client.query<{ id: string }>('select id from parcels where shop_id = $1 and code = $2', [
    ctx.shop.shopId,
    input.parcelCode,
  ]);
  if (!parcel.rows[0]) throw new NotFoundError('Parcel', input.parcelCode);
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'karigar_jobs',
    id: job.id,
    expectedVersion: job.version,
    set: { status: 'handed_over', parcel_id: parcel.rows[0].id },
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
