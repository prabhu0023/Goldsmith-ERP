/**
 * Settle Job (EP-19-S12, decision 4a): reconciliation B, per job, when its parcel is released.
 * Internal: no contract operation. The parcel release of EP-23 calls it inside its own
 * transaction; until then a test caller does. It locks the pool, then the job (EP-18-S5), and
 * reads every figure on the server: the issued gold, its earlier `returned` entries, the net
 * (gross less stone) of the job's pieces in its parcel and the allowance copied onto the order
 * copy at send (decision 1a). One `job_settlements` row and `settled_at` are written with the
 * audit entry; nothing is booked against the karigar and no live event is emitted here.
 */
import { DomainError, JOB_MESSAGES, type SettlementFigures, settlementFigures } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { insertScoped } from '../db/shop-context.js';
import { isInTransaction } from '../db/transaction.js';
import { updateVersioned } from '../db/versioned.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { lockPool } from '../pool/lock-pool.js';
import { loadJobForUpdate } from './job-store.js';

export interface JobSettlement extends SettlementFigures {
  issuedUnits: number;
  returnedUnits: number;
  netReturnedUnits: number;
  allowanceBp: number;
}

export async function settleJob(tx: Tx, ctx: OperationCtx, jobCode: string): Promise<JobSettlement> {
  if (!isInTransaction(tx.client)) throw new Error('settleJob must run inside a transaction');
  await lockPool(tx, ctx.shop);
  const job = await loadJobForUpdate(tx, ctx.shop, jobCode);
  if (job.settled_at !== null) throw new DomainError(JOB_MESSAGES.alreadySettled);
  if (job.parcel_id === null) throw new Error(`Job ${job.code} has no parcel to settle against`);
  const net = await tx.client.query<{ net_units: number }>(
    `select coalesce(sum(gross_units - stone_units), 0)::bigint as net_units from pieces
      where shop_id = $1 and job_id = $2 and parcel_id = $3`,
    [ctx.shop.shopId, job.id, job.parcel_id],
  );
  const returned = await tx.client.query<{ returned_units: number }>(
    `select coalesce(sum(delta_units), 0)::bigint as returned_units from pool_entries
      where shop_id = $1 and kind = 'returned' and ref_type = 'job' and ref_id = $2`,
    [ctx.shop.shopId, job.code],
  );
  // A job sent before EP-19 has no order copy; the karigar's allowance stands in for the one never copied.
  const allowance = await tx.client.query<{ allowance_bp: number }>(
    `select coalesce(oc.allowance_bp, k.wastage_bp) as allowance_bp
       from karigar_jobs j
       join karigars k on k.shop_id = j.shop_id and k.id = j.karigar_id
       left join order_copies oc on oc.shop_id = j.shop_id and oc.id = j.order_copy_id
      where j.id = $1`,
    [job.id],
  );
  const inputs = {
    issuedUnits: job.gold_issued_units,
    returnedUnits: returned.rows[0].returned_units,
    netReturnedUnits: net.rows[0].net_units,
    allowanceBp: allowance.rows[0].allowance_bp,
  };
  const figures = settlementFigures(inputs);
  await insertScoped(tx.client, ctx.shop, 'job_settlements', {
    job_id: job.id,
    issued_units: inputs.issuedUnits,
    net_returned_units: inputs.netReturnedUnits,
    loss_units: figures.lossUnits,
    allowance_bp: inputs.allowanceBp,
    allowed_loss_units: figures.allowedLossUnits,
    flagged: figures.flagged,
    settled_at: ctx.at,
    settled_by_name: ctx.by.name,
  });
  await updateVersioned(tx.client, ctx.shop, {
    table: 'karigar_jobs',
    id: job.id,
    expectedVersion: job.version,
    set: { settled_at: ctx.at },
  });
  await auditChange(tx, ctx, {
    kind: 'job_settled',
    entityId: job.code,
    ref: job.code,
    summary: `Job ${job.code} settled${figures.flagged ? ': loss above the allowance' : ''}`,
    before: { settledAt: null },
    after: {
      settledAt: ctx.at.toISOString(),
      issuedG: inputs.issuedUnits,
      returnedG: inputs.returnedUnits,
      netReturnedG: inputs.netReturnedUnits,
      lossG: figures.lossUnits,
      allowedLossG: figures.allowedLossUnits,
      allowanceBp: inputs.allowanceBp,
      flagged: figures.flagged,
    },
  });
  return { ...inputs, ...figures };
}
