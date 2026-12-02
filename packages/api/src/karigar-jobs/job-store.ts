/**
 * Reads and helpers shared by the job operations (EP-19). A job goes by its code (MO-2026-119);
 * dates are stored as Asia/Kolkata midnight in timestamptz columns and read back as shop dates.
 * The desk shape carries no lead, customer or money field.
 */
import { jobOverdueDays, type JobStatus, type OperationResult, shopDate, unitsToGrams } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { StaleWriteError } from '../db/versioned.js';
import { karigarUserIdOf } from '../live/audience-lookup.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';

export type DeskJob = OperationResult<'readJob'>['job'];

/** The job columns a transition needs, locked `for update`. */
export interface LockedJob {
  id: string;
  code: string;
  karigar_id: string;
  order_copy_id: string | null;
  status: JobStatus;
  stopped: boolean;
  gold_issued_units: number;
  confirmed_date: Date | null;
  bench_note: string | null;
  parcel_id: string | null;
  cancelled_at: Date | null;
  settled_at: Date | null;
  version: number;
}

/** The job with this code, locked `for update`; a miss (or another shop's job) is not_found. */
export async function loadJobForUpdate(tx: Tx, shop: ShopContext, code: string): Promise<LockedJob> {
  const { rows } = await tx.client.query<LockedJob>(
    `select id, code, karigar_id, order_copy_id, status, stopped, gold_issued_units, confirmed_date, bench_note, parcel_id, cancelled_at, settled_at, version
       from karigar_jobs where shop_id = $1 and code = $2 for update`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Job', code);
  return rows[0];
}

/** Refuse a write that names a version the job has moved past (EP-03-S5). */
export function assertJobVersion(job: LockedJob, expectedVersion: number): void {
  if (job.version !== expectedVersion) throw new StaleWriteError('KarigarJob', job.code, expectedVersion);
}

/**
 * The desk columns of `karigar_jobs j`, with its karigar, order copy and design. Reference images
 * are the order copy's, then the job's own, in position order.
 */
export const JOB_DESK_SELECT = `
  select j.id, j.code, j.title, j.style, j.qty, j.purity, j.status, j.stopped, j.sent_at, j.due_date,
         j.confirmed_date, j.target_gross_units, j.target_net_units, j.tolerance_units, j.gold_issued_units,
         j.bench_note, j.cancelled_at, j.settled_at, j.version,
         k.code as karigar_code, k.name as karigar_name,
         oc.code as order_copy_code, oc.allowance_bp, oc.brief, d.code as design_code,
         array(
           select f.code from attachments a
             join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
            where a.shop_id = j.shop_id and a.role = 'reference' and f.removed_at is null
              and (a.order_copy_id = j.order_copy_id or a.job_id = j.id)
            order by (a.order_copy_id is null), a.position
         ) as reference_file_ids
    from karigar_jobs j
    join karigars k on k.shop_id = j.shop_id and k.id = j.karigar_id
    left join order_copies oc on oc.shop_id = j.shop_id and oc.id = j.order_copy_id
    left join designs d on d.shop_id = oc.shop_id and d.id = oc.design_id`;

export interface DeskJobRow {
  id: string;
  code: string;
  title: string | null;
  style: string | null;
  qty: number | null;
  purity: string | null;
  status: JobStatus;
  stopped: boolean;
  sent_at: Date | null;
  due_date: Date | null;
  confirmed_date: Date | null;
  target_gross_units: number;
  target_net_units: number;
  tolerance_units: number;
  gold_issued_units: number;
  bench_note: string | null;
  cancelled_at: Date | null;
  settled_at: Date | null;
  version: number;
  karigar_code: string;
  karigar_name: string;
  order_copy_code: string | null;
  allowance_bp: number | null;
  brief: string | null;
  design_code: string | null;
  reference_file_ids: string[];
}

/** A stored Asia/Kolkata midnight as its shop date (YYYY-MM-DD). */
export const dateOf = (d: Date | null): string | null => (d === null ? null : shopDate(d.getTime()));

/** The job's agreed date and days past it at `now`; a cancelled job, or one without dates, is never overdue. */
export function jobTimes(
  row: { status: JobStatus; due_date: Date | null; confirmed_date: Date | null; cancelled_at: Date | null },
  now: Date,
): { agreedDate: string | null; overdueDays: number } {
  const confirmed = row.confirmed_date?.getTime() ?? null;
  const due = row.due_date?.getTime() ?? confirmed;
  if (due === null) return { agreedDate: null, overdueDays: 0 };
  const agreed = confirmed ?? due;
  const overdueDays = row.cancelled_at !== null ? 0 : jobOverdueDays({ status: row.status, dueDate: due, confirmedDate: confirmed }, now.getTime());
  return { agreedDate: shopDate(agreed), overdueDays };
}

export function toDeskJob(row: DeskJobRow, now: Date): DeskJob {
  return {
    id: row.code,
    orderCopyId: row.order_copy_code,
    title: row.title,
    style: row.style,
    qty: row.qty,
    purity: row.purity,
    karigar: { id: row.karigar_code, name: row.karigar_name },
    status: row.status,
    stopped: row.stopped,
    sentAt: row.sent_at?.toISOString() ?? null,
    dueDate: dateOf(row.due_date),
    confirmedDate: dateOf(row.confirmed_date),
    ...jobTimes(row, now),
    targetGrossG: unitsToGrams(row.target_gross_units),
    targetNetG: unitsToGrams(row.target_net_units),
    toleranceG: unitsToGrams(row.tolerance_units),
    goldIssuedG: unitsToGrams(row.gold_issued_units),
    allowanceBp: row.allowance_bp,
    brief: row.brief,
    referenceImageFileIds: row.reference_file_ids,
    benchNote: row.bench_note,
    designId: row.design_code,
    cancelledAt: row.cancelled_at?.toISOString() ?? null,
    settledAt: row.settled_at?.toISOString() ?? null,
    version: row.version,
  };
}

/**
 * Record "Karigar job status changed" (EP-19-S7) in the operation's transaction, for staff, the
 * owner and the karigar user linked to the job. The envelope carries the job code and version only.
 * `payload` is merged over `{ status }` for the notification rules (EP-20-S8 sends
 * `{ reason: 'stopped', problemId }`).
 */
export async function emitJobChanged(
  tx: Tx,
  ctx: OperationCtx,
  job: { code: string; karigarId: string; version: number; status: JobStatus; payload?: Record<string, unknown> },
): Promise<void> {
  await emitLiveEvent(tx, ctx.shop, 'karigar_job.status_changed', {
    entityId: job.code,
    entityVersion: job.version,
    at: ctx.at,
    payload: { status: job.status, ...job.payload },
    karigarUserId: await karigarUserIdOf(tx.client, ctx.shop, job.karigarId),
  });
}
