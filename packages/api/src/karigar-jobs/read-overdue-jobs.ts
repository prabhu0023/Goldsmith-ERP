/**
 * Read Overdue jobs (EP-19-S10): the open jobs past their agreed date, worst first, with the
 * karigar, the days over and whether the daily reminder went out today (Asia/Kolkata). The
 * Decisions card reads it. Owner and staff only; it changes nothing.
 */
import { type contract, shopDate } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { jobTimes } from './job-store.js';
import { byDaysOver, openJobs } from './read-job-tracker.js';

export const readOverdueJobs: Handler<typeof contract.readOverdueJobs> = async (tx, ctx) => {
  const today = shopDate(ctx.at.getTime());
  const jobs = (await openJobs(tx, ctx.shop))
    .map((row) => ({
      id: row.code,
      karigar: { id: row.karigar_code, name: row.karigar_name },
      overdueDays: jobTimes(row, ctx.at).overdueDays,
      reminded: row.last_reminder_at !== null && shopDate(row.last_reminder_at.getTime()) === today,
    }))
    .filter((job) => job.overdueDays > 0)
    .sort(byDaysOver);
  return { ok: true, count: jobs.length, jobs };
};
