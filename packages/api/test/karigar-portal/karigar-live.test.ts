/**
 * EP-20-S6 AC2 and S11 (server): a hand-over reaches the staff stream as "Parcel handed over by
 * karigar"; a job sent to Lakshmi reaches her stream and her bench, never Vijay's; a job passing
 * its agreed date reaches her stream and reads as late; and a sent job gives her a notice.
 * Same harness as test/karigar-jobs/job-live.test.ts.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { karigarOverdueJob } from '../../src/jobs/handlers/karigar-overdue.js';
import { describeDb } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { type LiveHarness, type LiveTestClient, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { notificationsOf, notifyConsumer } from '../notifications/notify-test-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addPurity } from '../reference/reference-test-helpers.js';
const JOB_CHANGED = 'Karigar job status changed';
const PARCEL_HANDED_OVER = 'Parcel handed over by karigar';
type Person = { id: string; token: string };
describeDb('EP-20 karigar live events', () => {
  let h: LiveHarness;
  let rajesh: Person;
  let lakshmi: Person;
  let vijay: Person;
  let staffStream: LiveTestClient;
  let lakshmiStream: LiveTestClient;
  let vijayStream: LiveTestClient;
  let jobId: string;
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await h.user('Rajesh Verma', 'staff');
    lakshmi = await h.user('Lakshmi Devi', 'karigar');
    vijay = await h.user('Vijay Kumar', 'karigar');
    await addPurity(h.pool, h.shop, { code: 'PUR-001', label: '22K', fineness: 916 });
    await addLedgerEntry(h.pool, h.shop, { kind: 'opening', deltaUnits: 8_125_800, note: 'Opening balance' });
    staffStream = await h.connect(rajesh.token);
    lakshmiStream = await h.connect(lakshmi.token);
    vijayStream = await h.connect(vijay.token);
  });
  afterAll(async () => {
    await h?.close();
  });
  const send = async (dueDate = '2026-11-28') => {
    const res = await h.call(
      'createOrderCopyAndJob',
      {
        title: 'Chettinad long haram',
        brief: 'Goddess Lakshmi centre',
        qty: 2,
        purityId: 'PUR-001',
        targetGrossG: '80.0000',
        targetNetG: '72.0000',
        toleranceG: '0.5000',
        karigarId: 'KG-LakshmiDevi',
        dueDate,
        goldIssuedG: '162.4000',
      },
      rajesh.token,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.id as string;
  };
  const jobEvent = (c: LiveTestClient, code: string, version?: number) =>
    c.waitFor(
      (m) =>
        m.type === 'event' && m.event.name === JOB_CHANGED && m.event.entityId === code && (version === undefined || m.event.entityVersion === version),
      2_000,
    );
  it('S11 AC1: a job Rajesh sends reaches Lakshmi’s stream within about a second, and her bench reads it', async () => {
    const t0 = Date.now();
    jobId = await send();
    await jobEvent(lakshmiStream, jobId, 1);
    expect(Date.now() - t0).toBeLessThan(1_000);
    const bench = await h.call('readMyBench', {}, lakshmi.token);
    expect((bench.body.jobs as Array<{ code: string }>).map((j) => j.code)).toContain(jobId);
  });
  it('S11 AC2: Vijay receives no event for Lakshmi’s job', async () => {
    await sleep(200);
    expect(vijayStream.events().filter((e) => e.entityType === 'karigar_job' || e.entityType === 'parcel')).toEqual([]);
  });
  it('S11 AC5: a sent job gives Lakshmi the notice naming the job', async () => {
    const consumer = notifyConsumer(h.pool, manualClock('2026-11-21T10:00:00Z'), h.shop);
    await consumer.drain();
    const notices = await notificationsOf(h.pool, h.shop, 'job_status_changed');
    expect(notices.filter((n) => n.recipient_user_id === lakshmi.id && n.entity_id === jobId).length).toBeGreaterThan(0);
  });
  it('S6 AC2: the hand-over reaches the staff stream as "Parcel handed over by karigar" with the parcel code', async () => {
    const steps: Array<[string, Record<string, unknown>]> = [
      ['acceptJob', { confirmedDate: '2026-11-26' }],
      ['startJob', {}],
      ['markJobReady', {}],
    ];
    for (const [i, [op, extra]] of steps.entries()) {
      const res = await h.call(op, { jobId, version: i + 1, ...extra }, lakshmi.token);
      expect(res.status, `${op}: ${JSON.stringify(res.body)}`).toBe(200);
    }
    const t0 = Date.now();
    const res = await h.call('handOver', { jobId, version: 4 }, lakshmi.token, { 'idempotency-key': 'live-hand-over-1' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const parcelCode = res.body.id as string;
    await staffStream.waitFor(
      (m) => m.type === 'event' && m.event.name === PARCEL_HANDED_OVER && m.event.entityId === parcelCode,
      2_000,
    );
    expect(Date.now() - t0).toBeLessThan(1_000);
    const event = staffStream.events().find((e) => e.name === PARCEL_HANDED_OVER && e.entityId === parcelCode);
    expect(event).toMatchObject({ entityType: 'parcel', entityVersion: 1 });
    // The job move also reaches Lakshmi as handed over.
    await jobEvent(lakshmiStream, jobId, 5);
    expect(vijayStream.events().filter((e) => e.entityType === 'parcel')).toEqual([]);
  });
  it('S11 AC4: a job passing its agreed date reaches Lakshmi’s stream and her bench reads it as days late', async () => {
    const late = await send('2026-11-21');
    // The desk agreed 18 Nov 2026; on 21 Nov the overdue job finds it three days late.
    await h.pool.query(`update karigar_jobs set due_date = '2026-11-18T00:00:00+05:30' where shop_id = $1 and code = $2`, [h.shop.shopId, late]);
    await makeScheduler(h.pool, manualClock('2026-11-21T10:00:00Z'), h.shop, [karigarOverdueJob]).tick();
    const { rows } = await h.pool.query<{ version: number }>('select version from karigar_jobs where shop_id = $1 and code = $2', [h.shop.shopId, late]);
    await jobEvent(lakshmiStream, late, rows[0].version);
    expect(vijayStream.events().filter((e) => e.entityType === 'karigar_job')).toEqual([]);
    const bench = await h.call('readMyBench', {}, lakshmi.token);
    const card = (bench.body.jobs as Array<{ code: string; agreedDate: string; overdueDays: number }>).find((j) => j.code === late);
    expect(card).toMatchObject({ agreedDate: '2026-11-18', overdueDays: 3 });
  });
});
