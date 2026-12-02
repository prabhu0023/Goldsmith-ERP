import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { karigarOverdueJob } from '../../src/jobs/handlers/karigar-overdue.js';
import { scheduleJob } from '../../src/jobs/job-store.js';
import { describeDb, type TestShop, testPool } from '../db/db-test-helpers.js';
import { addKarigarJob, makeScheduler, manualClock, newJobsShop, runsOf } from './job-test-helpers.js';

/** 00:05 Asia/Kolkata on 2 and 3 November 2026. */
const RUN_2_NOV = '2026-11-01T18:35:00Z';
const RUN_3_NOV = '2026-11-02T18:35:00Z';
/** Agreed dates at noon Asia/Kolkata. */
const noonIst = (date: string): string => `${date}T12:00:00+05:30`;

interface JobRow {
  overdue_since: Date | null;
  last_reminder_at: Date | null;
}

/** EP-10-S7: mark karigar jobs overdue and remind once a day. */
describeDb('karigar overdue job (EP-10-S7)', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(4);
  });
  afterAll(async () => {
    await pool.end();
  });

  const jobRow = async (shop: TestShop, id: string): Promise<JobRow> =>
    (
      await pool.query<JobRow>('select overdue_since, last_reminder_at from karigar_jobs where shop_id = $1 and id = $2', [
        shop.shopId,
        id,
      ])
    ).rows[0];
  const events = async (shop: TestShop, topic: string) =>
    (
      await pool.query<{ payload: Record<string, unknown> }>(
        'select payload from outbox_events where shop_id = $1 and topic = $2 order by created_at, id',
        [shop.shopId, topic],
      )
    ).rows.map((r) => r.payload);
  const reminders = (shop: TestShop) => events(shop, 'notify.karigar_job_overdue_reminder');

  it('S7 AC1: MO-2026-118 agreed for 1 Nov is overdue on 2 Nov, with one reminder', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, { code: 'MO-2026-118', dueDate: noonIst('2026-11-01'), karigarCode: 'KG-07' });
    const clock = manualClock(RUN_2_NOV);
    await makeScheduler(pool, clock, shop, [karigarOverdueJob]).tick();
    expect(await jobRow(shop, id)).toEqual({
      // Midnight Asia/Kolkata after the agreed date: the moment it became overdue.
      overdue_since: new Date('2026-11-01T18:30:00Z'),
      last_reminder_at: new Date(RUN_2_NOV),
    });
    expect(await reminders(shop)).toEqual([{ jobId: 'MO-2026-118', karigarId: 'KG-07', overdueDays: 1, date: '2026-11-02', stopped: false }]);
    expect(await runsOf(pool, shop, 'karigar-overdue')).toEqual([expect.objectContaining({ attempts: 1, result: 'ok' })]);
  });

  it('S7 AC2 / EP-19-S9 AC2: the confirmed date wins over the due date', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, {
      code: 'MO-2026-119',
      dueDate: noonIst('2026-11-01'),
      confirmedDate: noonIst('2026-11-05'),
    });
    await makeScheduler(pool, manualClock(RUN_2_NOV), shop, [karigarOverdueJob]).tick();
    expect(await jobRow(shop, id)).toEqual({ overdue_since: null, last_reminder_at: null });
    expect(await reminders(shop)).toEqual([]);
  });

  it('S7 AC3: a handed-over job is never overdue', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, { code: 'MO-2026-120', status: 'handed_over', dueDate: noonIst('2026-11-01') });
    await makeScheduler(pool, manualClock(RUN_2_NOV), shop, [karigarOverdueJob]).tick();
    expect(await jobRow(shop, id)).toEqual({ overdue_since: null, last_reminder_at: null });
    expect(await reminders(shop)).toEqual([]);
  });

  it('S7 AC4 / S4 AC3: a second run on the same day sends no second reminder', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, { code: 'MO-2026-121', dueDate: noonIst('2026-10-30') });
    const clock = manualClock(RUN_2_NOV);
    const scheduler = makeScheduler(pool, clock, shop, [karigarOverdueJob]);
    await scheduler.tick();
    const first = await jobRow(shop, id);
    clock.set('2026-11-02T05:00:00Z');
    await scheduleJob(pool, shop, {
      jobName: 'karigar-overdue',
      runKey: '2026-11-02-again',
      dueAt: clock.now(),
      maxAttempts: 3,
      now: clock.now(),
    });
    await scheduler.tick();
    expect(await runsOf(pool, shop, 'karigar-overdue')).toEqual([
      expect.objectContaining({ result: 'ok' }),
      expect.objectContaining({ result: 'ok' }),
    ]);
    expect(await reminders(shop)).toEqual([{ jobId: 'MO-2026-121', karigarId: 'KG-MO-2026-121', overdueDays: 3, date: '2026-11-02', stopped: false }]);
    expect(await jobRow(shop, id)).toEqual(first);
  });

  it('S7 AC5: "passed its agreed date" is published on the first day only; the next day reminds again', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, { code: 'MO-2026-122', dueDate: noonIst('2026-11-01') });
    const clock = manualClock(RUN_2_NOV);
    const scheduler = makeScheduler(pool, clock, shop, [karigarOverdueJob]);
    await scheduler.tick();
    clock.set(RUN_3_NOV);
    await scheduler.tick();
    expect(await events(shop, 'karigar_job.overdue')).toEqual([
      { jobId: 'MO-2026-122', overdueSince: '2026-11-01T18:30:00.000Z' },
    ]);
    expect((await reminders(shop)).map((r) => [r.date, r.overdueDays])).toEqual([
      ['2026-11-02', 1],
      ['2026-11-03', 2],
    ]);
    expect(await jobRow(shop, id)).toEqual({
      overdue_since: new Date('2026-11-01T18:30:00Z'),
      last_reminder_at: new Date(RUN_3_NOV),
    });
    const audits = await pool.query<{ kind: string }>(
      `select kind from audit_entries where shop_id = $1 and reference = 'MO-2026-122' order by at`,
      [shop.shopId],
    );
    expect(audits.rows.map((r) => r.kind)).toEqual(['job_marked_overdue', 'job_reminder_sent']);
  });

  // EP-19-S9: the overdue job against the real karigar_jobs table.
  const setJob = (shop: TestShop, id: string, sql: string) =>
    pool.query(`update karigar_jobs set ${sql} where shop_id = $1 and id = $2`, [shop.shopId, id]);

  it('EP-19-S9 AC1: MO-2026-121 for KG-02, due 30 Oct and on the bench, is 3 days over on 2 Nov with one reminder', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, { code: 'MO-2026-121', dueDate: noonIst('2026-10-30'), karigarCode: 'KG-02' });
    await makeScheduler(pool, manualClock(RUN_2_NOV), shop, [karigarOverdueJob]).tick();
    expect(await jobRow(shop, id)).toEqual({ overdue_since: new Date('2026-10-30T18:30:00Z'), last_reminder_at: new Date(RUN_2_NOV) });
    expect(await reminders(shop)).toEqual([{ jobId: 'MO-2026-121', karigarId: 'KG-02', overdueDays: 3, date: '2026-11-02', stopped: false }]);
  });

  it('EP-19-S9 AC3: a job still in sent, never accepted, is overdue from the day after its due date', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, { code: 'MO-2026-131', status: 'sent', dueDate: noonIst('2026-11-01') });
    await makeScheduler(pool, manualClock(RUN_2_NOV), shop, [karigarOverdueJob]).tick();
    expect((await jobRow(shop, id)).overdue_since).toEqual(new Date('2026-11-01T18:30:00Z'));
    expect((await reminders(shop)).map((r) => [r.jobId, r.overdueDays])).toEqual([['MO-2026-131', 1]]);
  });

  it('EP-19-S9 AC4: once an overdue job is handed over the next run sends no reminder', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, { code: 'MO-2026-132', status: 'ready', dueDate: noonIst('2026-11-01') });
    const clock = manualClock(RUN_2_NOV);
    const scheduler = makeScheduler(pool, clock, shop, [karigarOverdueJob]);
    await scheduler.tick();
    await setJob(shop, id, `status = 'handed_over'`);
    clock.set(RUN_3_NOV);
    await scheduler.tick();
    expect((await reminders(shop)).map((r) => r.date)).toEqual(['2026-11-02']);
  });

  it('EP-19-S9 rule: a cancelled job is never overdue and gets no reminder', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, { code: 'MO-2026-133', status: 'sent', dueDate: noonIst('2026-10-30') });
    await setJob(shop, id, `cancelled_at = '2026-10-31T05:00:00Z'`);
    await makeScheduler(pool, manualClock(RUN_2_NOV), shop, [karigarOverdueJob]).tick();
    expect(await jobRow(shop, id)).toEqual({ overdue_since: null, last_reminder_at: null });
    expect(await reminders(shop)).toEqual([]);
  });

  it('EP-19-S9 rule: a stopped job is still overdue; its reminder says it is stopped', async () => {
    const shop = await newJobsShop(pool);
    const id = await addKarigarJob(pool, shop, { code: 'MO-2026-134', dueDate: noonIst('2026-11-01'), karigarCode: 'KG-03' });
    await setJob(shop, id, 'stopped = true');
    await makeScheduler(pool, manualClock(RUN_2_NOV), shop, [karigarOverdueJob]).tick();
    expect(await reminders(shop)).toEqual([{ jobId: 'MO-2026-134', karigarId: 'KG-03', overdueDays: 1, date: '2026-11-02', stopped: true }]);
  });
});
