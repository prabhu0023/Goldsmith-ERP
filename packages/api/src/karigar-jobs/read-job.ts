/**
 * Read Job (EP-19-S5): one job as the desk sees it, for owner and staff (a karigar reads their own
 * through readMyJob). No lead, customer or money field. An unknown job is not_found.
 */
import type { contract } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { type DeskJobRow, JOB_DESK_SELECT, toDeskJob } from './job-store.js';

export const readJob: Handler<typeof contract.readJob> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<DeskJobRow>(`${JOB_DESK_SELECT} where j.shop_id = $1 and j.code = $2`, [
    ctx.shop.shopId,
    input.jobId,
  ]);
  if (!rows[0]) throw new NotFoundError('Job', input.jobId);
  return { ok: true, job: toDeskJob(rows[0], ctx.at) };
};
