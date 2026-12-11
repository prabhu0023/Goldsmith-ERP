/**
 * Read Job tracker (EP-19-S8): the shop's open jobs in lanes Sent, Accepted, On the bench and
 * Ready, and the late ones again in the Overdue lane, worst first. A job is open while it is not
 * handed over and not cancelled. Days over are whole Asia/Kolkata days past the agreed date
 * (confirmed date, else due date), computed here at the server's time. Owner and staff only.
 */
import { type contract, KARIGAR_MESSAGES, type JobStatus } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler } from '../pipeline/registry.js';
import { jobTimes } from './job-store.js';

export interface OpenJobRow {
  code: string;
  title: string | null;
  qty: number | null;
  status: JobStatus;
  stopped: boolean;
  due_date: Date | null;
  confirmed_date: Date | null;
  cancelled_at: Date | null;
  last_reminder_at: Date | null;
  version: number;
  karigar_code: string;
  karigar_name: string;
  lead_code: string | null;
}

/** The shop's open jobs, earliest agreed date first; `karigarId` (karigars.id) narrows to one karigar. */
export async function openJobs(tx: Tx, shop: ShopContext, karigarId?: string): Promise<OpenJobRow[]> {
  const params: unknown[] = [shop.shopId];
  let karigarSql = '';
  if (karigarId !== undefined) {
    params.push(karigarId);
    karigarSql = ' and j.karigar_id = $2';
  }
  const { rows } = await tx.client.query<OpenJobRow>(
    `select j.code, j.title, j.qty, j.status, j.stopped, j.due_date, j.confirmed_date, j.cancelled_at,
            j.last_reminder_at, j.version, k.code as karigar_code, k.name as karigar_name, l.code as lead_code
       from karigar_jobs j
       join karigars k on k.shop_id = j.shop_id and k.id = j.karigar_id
       left join order_copies oc on oc.shop_id = j.shop_id and oc.id = j.order_copy_id
       left join leads l on l.shop_id = oc.shop_id and l.id = oc.lead_id
      where j.shop_id = $1 and j.status <> 'handed_over' and j.cancelled_at is null${karigarSql}
      order by coalesce(j.confirmed_date, j.due_date) nulls last, j.code`,
    params,
  );
  return rows;
}

type Card = ReturnType<typeof toCard>;

const toCard = (row: OpenJobRow, now: Date) => ({
  id: row.code,
  title: row.title,
  karigar: { id: row.karigar_code, name: row.karigar_name },
  qty: row.qty,
  status: row.status,
  ...jobTimes(row, now),
  stopped: row.stopped,
  version: row.version,
  leadId: row.lead_code,
});

/** Worst first, then by job code. */
export const byDaysOver = (a: { overdueDays: number; id: string }, b: { overdueDays: number; id: string }): number =>
  b.overdueDays - a.overdueDays || a.id.localeCompare(b.id);

export const readJobTracker: Handler<typeof contract.readJobTracker> = async (tx, ctx, input) => {
  let karigarId: string | undefined;
  if (input.karigarId !== undefined) {
    const { rows } = await tx.client.query<{ id: string }>('select id from karigars where shop_id = $1 and code = $2', [
      ctx.shop.shopId,
      input.karigarId,
    ]);
    if (!rows[0]) throw new ValidationError('karigarId', KARIGAR_MESSAGES.noKarigar);
    karigarId = rows[0].id;
  }
  const cards = (await openJobs(tx, ctx.shop, karigarId)).map((row) => toCard(row, ctx.at));
  const lane = (status: Exclude<JobStatus, 'handed_over'>): Card[] => cards.filter((c) => c.status === status);
  return {
    ok: true,
    lanes: { sent: lane('sent'), accepted: lane('accepted'), on_bench: lane('on_bench'), ready: lane('ready') },
    overdue: cards.filter((c) => c.overdueDays > 0).sort(byDaysOver),
    total: cards.length,
  };
};
