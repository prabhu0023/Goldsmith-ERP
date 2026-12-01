/**
 * Read Job settlement (EP-19-S12): the figures stored when the job's parcel was released, as
 * four-decimal gram strings (`lossG` may be zero or negative), with the allowance and the flag.
 * Owner only: a karigar or staff member does not see the flag. An unknown or unsettled job is not_found.
 */
import { type contract, unitsToGrams } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';

interface Row {
  issued_units: number;
  net_returned_units: number;
  loss_units: number;
  allowed_loss_units: number;
  allowance_bp: number;
  flagged: boolean;
  settled_at: Date;
}

export const readJobSettlement: Handler<typeof contract.readJobSettlement> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<Row>(
    `select s.issued_units, s.net_returned_units, s.loss_units, s.allowed_loss_units, s.allowance_bp, s.flagged, s.settled_at
       from job_settlements s
       join karigar_jobs j on j.shop_id = s.shop_id and j.id = s.job_id
      where s.shop_id = $1 and j.code = $2`,
    [ctx.shop.shopId, input.jobId],
  );
  const row = rows[0];
  if (!row) throw new NotFoundError('Job settlement', input.jobId);
  return {
    ok: true,
    settlement: {
      jobId: input.jobId,
      issuedG: unitsToGrams(row.issued_units),
      // Loss = issued − earlier returns − net returned, so the returns are what the loss leaves out.
      returnedG: unitsToGrams(row.issued_units - row.net_returned_units - row.loss_units),
      netReturnedG: unitsToGrams(row.net_returned_units),
      lossG: unitsToGrams(row.loss_units),
      allowedLossG: unitsToGrams(row.allowed_loss_units),
      allowanceBp: row.allowance_bp,
      flagged: row.flagged,
      settledAt: row.settled_at.toISOString(),
    },
  };
};
