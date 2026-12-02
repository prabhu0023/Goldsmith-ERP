/**
 * The karigar's view of one job (EP-05-S3 AC5, EP-19-S5): the bench fields and the targets the
 * piece must meet, no customer, lead, price or gold-issued figure. Shared by listMyJobs and
 * readMyJob.
 *
 * `referenceImageKey` is the file id (FILE-…) of the first reference image attachment (EP-09) of
 * the job, else of its order copy, or null; the karigar gets its link from readFileLinks. EP-09
 * replaced the karigar_jobs.ref_image_key column with attachments. The brief is the order copy's.
 */
import { type OperationResult, unitsToGrams } from '@goldsmith/shared';
import { dateOf, jobTimes } from '../karigar-jobs/job-store.js';

export type MyJob = OperationResult<'readMyJob'>['job'];

/** The karigar_jobs columns a karigar may see. */
export const MY_JOB_COLUMNS = `id, code, title, style, qty, purity, status, due_date, confirmed_date, stopped,
  target_gross_units, target_net_units, tolerance_units, bench_note, cancelled_at, version,
  (select oc.brief from order_copies oc
    where oc.shop_id = karigar_jobs.shop_id and oc.id = karigar_jobs.order_copy_id) as brief,
  (select f.code from attachments a
     join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
    where a.shop_id = karigar_jobs.shop_id and a.role = 'reference' and f.removed_at is null
      and (a.job_id = karigar_jobs.id or a.order_copy_id = karigar_jobs.order_copy_id)
    order by (a.job_id is null), a.position limit 1) as reference_file_id`;

export interface MyJobRow {
  id: string;
  code: string;
  title: string | null;
  style: string | null;
  qty: number | null;
  purity: string | null;
  status: MyJob['status'];
  due_date: Date | null;
  confirmed_date: Date | null;
  stopped: boolean;
  target_gross_units: number;
  target_net_units: number;
  tolerance_units: number;
  bench_note: string | null;
  cancelled_at: Date | null;
  version: number;
  brief: string | null;
  reference_file_id: string | null;
}

export function toMyJob(row: MyJobRow, now: Date): MyJob {
  const { agreedDate, overdueDays } = jobTimes(row, now);
  return {
    code: row.code,
    title: row.title,
    style: row.style,
    qty: row.qty,
    purity: row.purity,
    status: row.status,
    dueDate: dateOf(row.due_date),
    confirmedDate: dateOf(row.confirmed_date),
    stopped: row.stopped,
    cancelledAt: row.cancelled_at?.toISOString() ?? null,
    referenceImageKey: row.reference_file_id,
    brief: row.brief,
    targetGrossG: unitsToGrams(row.target_gross_units),
    targetNetG: unitsToGrams(row.target_net_units),
    toleranceG: unitsToGrams(row.tolerance_units),
    agreedDate,
    overdueDays,
    benchNote: row.bench_note,
    version: row.version,
  };
}
