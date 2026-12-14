/**
 * Failed and missed job alerts (EP-37-S6). Failures go through the real scheduler's onJobFailed;
 * missed runs are judged by checkMissedRuns from the EP-10 tables alone, with no scheduler.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { JobDefinition } from '../../../src/jobs/job-definition.js';
import { scheduleJob } from '../../../src/jobs/job-store.js';
import { jobFailedAlert } from '../../../src/observability/alerts/alert-route.js';
import { acknowledgeAlert } from '../../../src/observability/alerts/alert-store.js';
import { checkMissedRuns, EXPECTED_SCHEDULES, type ExpectedSchedule } from '../../../src/observability/missed-runs.js';
import { describeDb, testPool } from '../../db/db-test-helpers.js';
import { makeScheduler, manualClock, testJob } from '../../jobs/job-test-helpers.js';
import { type NotifyShop, notificationsOf, notifyShop } from '../../notifications/notify-test-helpers.js';
import { alertsOf, backdateShop, testRoute } from './alert-test-helpers.js';

const scheduleOf = (name: string): ExpectedSchedule => {
  const found = EXPECTED_SCHEDULES.find((s) => s.jobName === name);
  if (!found) throw new Error(`no expected schedule for ${name}`);
  return found;
};

describeDb('EP-37-S6 job alerts', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });

  async function shop(): Promise<NotifyShop> {
    const s = await notifyShop(pool, 'Job alerts shop');
    await backdateShop(pool, s);
    return s;
  }

  let runNo = 0;
  async function addRun(s: NotifyShop, jobName: string, scheduledAt: string, startedAt: string): Promise<void> {
    runNo += 1;
    await pool.query(
      `insert into job_runs (shop_id, code, job_name, scheduled_at, started_at, finished_at, attempts, result)
       values ($1, $2, $3, $4, $5, $5, 1, 'ok')`,
      [s.shopId, `RUN-T-${runNo}-${Math.random()}`, jobName, new Date(scheduledAt), new Date(startedAt)],
    );
  }

  it('expects the SLA, overdue, token expiry and 9 am wishes schedules from the production jobs', () => {
    expect(scheduleOf('wishes-9am').schedule).toEqual({ kind: 'daily', hour: 9, minute: 0 });
    expect(scheduleOf('karigar-overdue').schedule).toEqual({ kind: 'daily', hour: 0, minute: 5 });
    expect(scheduleOf('lead-sla-timers').schedule).toEqual({ kind: 'every', minutes: 1 });
    expect(scheduleOf('edit-token-expiry').schedule).toEqual({ kind: 'every', minutes: 1 });
    expect(scheduleOf('lead-sla-breach').schedule).toEqual({ kind: 'delay' });
  });

  it('AC1: the SLA breach job failing its last attempt gives an alert naming the job and the error text', async () => {
    const s = await shop();
    const clock = manualClock('2026-11-21T06:00:00.000Z');
    const { route, mails } = testRoute(pool, clock);
    const job: JobDefinition = testJob(
      'lead-sla-breach',
      async () => {
        throw new Error('deadlock detected while marking LD-2026-713 late');
      },
      { maxAttempts: 1 },
    );
    await scheduleJob(pool, s.ctx, { jobName: job.name, runKey: 'LD-2026-713', dueAt: clock.now(), maxAttempts: 1, now: clock.now(), payload: {} });
    await makeScheduler(pool, clock, s, [job], {
      onJobFailed: async (f) => {
        await route.raise(jobFailedAlert(f, clock.now(), { daily: false }));
      },
    }).tick();
    const alerts = await alertsOf(pool, s, 'job_failed');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].subject).toBe('lead-sla-breach failed');
    expect(alerts[0].message).toContain('lead-sla-breach');
    expect(alerts[0].message).toContain('deadlock detected while marking LD-2026-713 late');
    expect(alerts[0].ref).toMatch(/^RUN-/);
    expect(mails.sent).toHaveLength(1);
  });

  it('AC2: no 9 am wishes run by 09:30 Asia/Kolkata gives job_missed naming the job and an owner notice; at 09:29 nothing', async () => {
    const s = await shop();
    const clock = manualClock('2026-11-21T03:59:00.000Z'); // 09:29 IST
    const { route, mails } = testRoute(pool, clock);
    const schedules = [scheduleOf('wishes-9am')];
    expect(await checkMissedRuns({ pool, route, now: clock.now(), graceMinutes: 30, shopIds: [s.shopId], schedules })).toEqual([]);
    clock.set('2026-11-21T04:00:00.000Z'); // 09:30 IST
    const missed = await checkMissedRuns({ pool, route, now: clock.now(), graceMinutes: 30, shopIds: [s.shopId], schedules });
    expect(missed.map((m) => m.jobName)).toEqual(['wishes-9am']);
    const alerts = await alertsOf(pool, s, 'job_missed');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ subject: 'wishes-9am did not run', ref: 'wishes-9am', group_key: 'job_missed:wishes-9am:2026-11-21' });
    expect(alerts[0].message).toContain('09:00 Asia/Kolkata on 2026-11-21');
    expect(mails.sent).toHaveLength(1);
    const notices = await notificationsOf(pool, s, 'ops_alert');
    expect(notices.map((n) => [n.recipient_user_id, n.channel])).toEqual([[s.sanjay.id, 'app']]);
    expect(notices[0].variables).toMatchObject({ subject: 'wishes-9am did not run' });
  });

  it('S10: after the missed wishes alert is acknowledged, the next checks that day raise no new alert, email or owner notice', async () => {
    const s = await shop();
    const clock = manualClock('2026-11-21T04:00:00.000Z'); // 09:30 IST
    const { route, mails } = testRoute(pool, clock);
    const schedules = [scheduleOf('wishes-9am')];
    await checkMissedRuns({ pool, route, now: clock.now(), graceMinutes: 30, shopIds: [s.shopId], schedules });
    const [first] = await alertsOf(pool, s, 'job_missed');
    expect((await acknowledgeAlert(pool, s.ctx, first.code, 'Asha', clock.now())).result).toBe('acknowledged');
    for (const at of ['2026-11-21T04:01:00.000Z', '2026-11-21T04:02:00.000Z']) {
      clock.set(at);
      await checkMissedRuns({ pool, route, now: clock.now(), graceMinutes: 30, shopIds: [s.shopId], schedules });
    }
    const alerts = await alertsOf(pool, s, 'job_missed');
    expect(alerts.map((a) => [a.code, a.status, a.count])).toEqual([[first.code, 'acknowledged', 3]]);
    expect(mails.sent).toHaveLength(1);
    expect(await notificationsOf(pool, s, 'ops_alert')).toHaveLength(1);
  });
  it('AC3: a token expiry run late but inside the grace period, or a late wishes run, raises nothing; past the grace it does', async () => {
    const s = await shop();
    const clock = manualClock('2026-11-21T04:01:00.000Z'); // 09:31 IST
    const { route } = testRoute(pool, clock);
    const schedules = [scheduleOf('edit-token-expiry'), scheduleOf('wishes-9am')];
    await addRun(s, 'edit-token-expiry', '2026-11-21T03:40:00.000Z', '2026-11-21T03:41:00.000Z'); // 20 min ago
    await addRun(s, 'wishes-9am', '2026-11-21T03:30:00.000Z', '2026-11-21T03:50:00.000Z'); // ran 20 min late
    expect(await checkMissedRuns({ pool, route, now: clock.now(), graceMinutes: 30, shopIds: [s.shopId], schedules })).toEqual([]);
    clock.set('2026-11-21T04:13:00.000Z'); // 32 min after the last token expiry run
    const missed = await checkMissedRuns({ pool, route, now: clock.now(), graceMinutes: 30, shopIds: [s.shopId], schedules });
    expect(missed.map((m) => m.jobName)).toEqual(['edit-token-expiry']);
    expect(missed[0].message).toContain('not started since 2026-11-21T03:41:00.000Z');
  });

  it('AC4: the overdue karigar job failing three days in a row gives one alert per day; repeats on a day are grouped', async () => {
    const s = await shop();
    const clock = manualClock('2026-11-20T18:40:00.000Z'); // 00:10 IST on 21 Nov
    const { route, mails } = testRoute(pool, clock);
    const failing = testJob(
      'karigar-overdue',
      async () => {
        throw new Error('relation karigar_jobs is locked');
      },
      { schedule: { kind: 'daily', hour: 0, minute: 5 }, maxAttempts: 1 },
    );
    const onJobFailed = async (f: Parameters<typeof jobFailedAlert>[0]) => {
      await route.raise(jobFailedAlert(f, clock.now(), { daily: true }));
    };
    for (let day = 0; day < 3; day++) {
      await makeScheduler(pool, clock, s, [failing], { onJobFailed }).tick();
      if (day === 2) {
        // A second failure on the same day (e.g. a manual rerun) joins that day's alert.
        clock.advance(3600_000);
        await onJobFailed({ shopId: s.shopId, jobName: 'karigar-overdue', runCode: 'RUN-2026-09999', attempts: 1, errorText: 'relation karigar_jobs is locked' });
      }
      clock.set(new Date(Date.parse('2026-11-20T18:40:00.000Z') + (day + 1) * 86_400_000));
    }
    const alerts = await alertsOf(pool, s, 'job_failed');
    expect(alerts.map((a) => [a.group_key, a.count])).toEqual([
      ['job_failed:karigar-overdue:2026-11-21', 1],
      ['job_failed:karigar-overdue:2026-11-22', 1],
      ['job_failed:karigar-overdue:2026-11-23', 2],
    ]);
    expect(mails.sent).toHaveLength(3);
  });

  it('AC5: with no scheduler running at all, every expected schedule that passed is reported', async () => {
    const s = await shop();
    const clock = manualClock('2026-11-21T05:00:00.000Z'); // 10:30 IST
    const { route } = testRoute(pool, clock);
    await scheduleJob(pool, s.ctx, {
      jobName: 'lead-sla-breach',
      runKey: 'LD-2026-800',
      dueAt: new Date('2026-11-21T03:00:00.000Z'),
      maxAttempts: 3,
      now: new Date('2026-11-21T02:00:00.000Z'),
      payload: {},
    });
    const missed = await checkMissedRuns({ pool, route, now: clock.now(), graceMinutes: 30, shopIds: [s.shopId] });
    expect(missed.map((m) => m.jobName).sort()).toEqual([
      'approval-overdue',
      'edit-token-expiry',
      'karigar-overdue',
      'lead-sla-breach',
      'lead-sla-timers',
      'ops-retention',
      'wishes-9am',
    ]);
    expect((await alertsOf(pool, s, 'job_missed')).map((a) => a.ref).sort()).toEqual([
      'approval-overdue',
      'edit-token-expiry',
      'karigar-overdue',
      'lead-sla-breach',
      'lead-sla-timers',
      'ops-retention',
      'wishes-9am',
    ]);
    // The next pass the same day groups instead of alerting again.
    clock.advance(60_000);
    await checkMissedRuns({ pool, route, now: clock.now(), graceMinutes: 30, shopIds: [s.shopId] });
    expect((await alertsOf(pool, s, 'job_missed')).every((a) => a.count === 2)).toBe(true);
  });
});
