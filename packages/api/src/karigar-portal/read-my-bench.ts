/**
 * Read My Bench (EP-20-S3): the signed-in karigar's open jobs (not handed over, not cancelled),
 * earliest agreed date (confirmed, else due) first, then by code, and how many jobs they handed
 * over in the current Asia/Kolkata calendar year. Found through the karigar record on the caller's
 * user row; a caller without one gets an empty bench (EP-20-S1 AC3).
 */
import { type contract, shopDate, shopDateTime } from '@goldsmith/shared';
import { callerKarigarId } from '../auth/karigar-scope.js';
import type { Handler } from '../pipeline/registry.js';
import { MY_JOB_COLUMNS, type MyJobRow, toMyJob } from '../services/my-job-row.js';
export const readMyBench: Handler<typeof contract.readMyBench> = async (tx, ctx) => {
  const karigarId = await callerKarigarId(tx, ctx);
  if (karigarId === null) return { ok: true, jobs: [], finishedThisYear: 0 };
  const { rows } = await tx.client.query<MyJobRow>(
    `select ${MY_JOB_COLUMNS} from karigar_jobs
      where shop_id = $1 and karigar_id = $2 and status <> 'handed_over' and cancelled_at is null
      order by coalesce(confirmed_date, due_date) nulls last, code, id`,
    [ctx.shop.shopId, karigarId],
  );
  const year = Number(shopDate(ctx.at.getTime()).slice(0, 4));
  const from = new Date(shopDateTime(`${year}-01-01`, 0, 0));
  const to = new Date(shopDateTime(`${year + 1}-01-01`, 0, 0));
  const finished = await tx.client.query<{ n: number }>(
    `select count(*)::int as n from karigar_jobs
      where shop_id = $1 and karigar_id = $2 and handed_over_at >= $3 and handed_over_at < $4`,
    [ctx.shop.shopId, karigarId, from, to],
  );
  return { ok: true, jobs: rows.map((row) => toMyJob(row, ctx.at)), finishedThisYear: finished.rows[0]?.n ?? 0 };
};
