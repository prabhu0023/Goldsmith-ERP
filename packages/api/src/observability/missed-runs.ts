/**
 * The missed-run check (EP-37-S6 AC2, AC3, AC5), run outside the job runner by `ops:watch`: it
 * reads only the schedule and the EP-10 tables, so it works with no scheduler running. Each
 * expected schedule (from productionJobs) is judged in Asia/Kolkata plus the grace period
 * (JOB_MISSED_GRACE_MINUTES, answered 30):
 *   - daily (wishes-9am 09:00, karigar-overdue 00:05): once today's time plus grace has passed,
 *     a JobRun scheduled at today's time must exist;
 *   - every N minutes (lead-sla-timers, edit-token-expiry): the newest JobRun must have started
 *     within N + grace minutes;
 *   - delay (lead-sla-breach, lead-escalation): no pending row may sit unclaimed past its due
 *     time plus grace.
 * A missed run raises job_missed, one per job per Asia/Kolkata day (repeats are grouped); missed
 * 9 am wishes also give the owner an in-app notice.
 */
import { shopDate, shopDateTime } from '@goldsmith/shared';
import type pg from 'pg';
import type { JobSchedule } from '../jobs/job-definition.js';
import { productionJobs } from '../jobs/production-jobs.js';
import { type AlertRoute, alertTime, endOfShopDay } from './alerts/alert-route.js';
import type { AlertInput } from './alerts/alert-store.js';

const MIN = 60_000;
export const WISHES_JOB = 'wishes-9am';

export interface ExpectedSchedule {
  jobName: string;
  schedule: JobSchedule;
}

/** One entry per production job, with the schedule it runs on. */
export const EXPECTED_SCHEDULES: readonly ExpectedSchedule[] = productionJobs.map((j) => ({ jobName: j.name, schedule: j.schedule }));

export interface MissedRun {
  shopId: string;
  jobName: string;
  /** When the missing run was due. */
  dueAt: Date;
  message: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');

export async function findMissedRuns(
  pool: pg.Pool,
  shopId: string,
  now: Date,
  graceMinutes: number,
  schedules: readonly ExpectedSchedule[] = EXPECTED_SCHEDULES,
): Promise<MissedRun[]> {
  const grace = graceMinutes * MIN;
  const shop = await pool.query<{ created_at: Date }>('select created_at from shops where id = $1', [shopId]);
  const createdAt = shop.rows[0]?.created_at;
  if (!createdAt) return [];
  const missed: MissedRun[] = [];
  for (const { jobName, schedule } of schedules) {
    if (schedule.kind === 'daily') {
      const today = shopDate(now.getTime());
      const dueAt = new Date(shopDateTime(today, schedule.hour, schedule.minute));
      if (now.getTime() < dueAt.getTime() + grace || createdAt >= dueAt) continue;
      const run = await pool.query('select 1 from job_runs where shop_id = $1 and job_name = $2 and scheduled_at = $3 limit 1', [
        shopId,
        jobName,
        dueAt,
      ]);
      if (run.rows.length === 0) {
        missed.push({
          shopId,
          jobName,
          dueAt,
          message: `Job ${jobName} was due at ${pad(schedule.hour)}:${pad(schedule.minute)} Asia/Kolkata on ${today} (${alertTime(dueAt)}) and has no run ${graceMinutes} minutes later.`,
        });
      }
    } else if (schedule.kind === 'every') {
      const { rows } = await pool.query<{ last: Date | null }>(
        'select max(started_at) as last from job_runs where shop_id = $1 and job_name = $2',
        [shopId, jobName],
      );
      const last = rows[0]?.last ?? null;
      const since = last ?? createdAt;
      const dueAt = new Date(since.getTime() + schedule.minutes * MIN);
      if (now.getTime() > dueAt.getTime() + grace) {
        missed.push({
          shopId,
          jobName,
          dueAt,
          message: `Job ${jobName} runs every ${schedule.minutes} minute${schedule.minutes === 1 ? '' : 's'} and has ${
            last ? `not started since ${alertTime(last)}` : 'never run'
          }; the grace period is ${graceMinutes} minutes.`,
        });
      }
    } else {
      const { rows } = await pool.query<{ n: number; first: Date | null }>(
        `select count(*)::int as n, min(due_at) as first from pending_jobs
          where shop_id = $1 and job_name = $2 and status = 'pending' and run_id is null
            and due_at < $3::timestamptz - make_interval(mins => $4)`,
        [shopId, jobName, now, graceMinutes],
      );
      const { n, first } = rows[0];
      if (n > 0 && first) {
        missed.push({
          shopId,
          jobName,
          dueAt: first,
          message: `Job ${jobName} has ${n} run${n === 1 ? '' : 's'} not started ${graceMinutes} minutes after due; the oldest was due at ${alertTime(first)}.`,
        });
      }
    }
  }
  return missed;
}

/** The job_missed alert: one per job per Asia/Kolkata day. */
export function jobMissedAlert(missed: MissedRun, now: Date): AlertInput {
  return {
    shopId: missed.shopId,
    kind: 'job_missed',
    subject: `${missed.jobName} did not run`,
    severity: 'normal',
    message: missed.message,
    ref: missed.jobName,
    groupKey: `job_missed:${missed.jobName}:${shopDate(now.getTime())}`,
    groupUntil: endOfShopDay(now),
    notifyOwner: missed.jobName === WISHES_JOB,
  };
}

export interface MissedRunCheckOptions {
  pool: pg.Pool;
  route: AlertRoute;
  now: Date;
  graceMinutes: number;
  /** Only these shops (tests); default every shop. */
  shopIds?: readonly string[];
  schedules?: readonly ExpectedSchedule[];
}

/** Find every missed run and raise its alert. */
export async function checkMissedRuns(options: MissedRunCheckOptions): Promise<MissedRun[]> {
  const ids = options.shopIds ?? (await options.pool.query<{ id: string }>('select id from shops order by created_at, id')).rows.map((r) => r.id);
  const all: MissedRun[] = [];
  for (const shopId of ids) {
    const missed = await findMissedRuns(options.pool, shopId, options.now, options.graceMinutes, options.schedules);
    for (const m of missed) await options.route.raise(jobMissedAlert(m, options.now));
    all.push(...missed);
  }
  return all;
}
