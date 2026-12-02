/**
 * EP-20-S8: Raise a Problem on a job stores an open problem (PR-NNN, target kind job) and stops the
 * job in one transaction with problem_raised; every later move is refused with the stopped
 * sentence, and the owner hears about it through "Karigar job status changed" and the EP-11-S4
 * stopped notice. A handed-over or cancelled job is refused; another karigar's job is not_found.
 */
import { JOB_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { manualClock } from '../jobs/job-test-helpers.js';
import { type LiveHarness, startLiveHarness } from '../live/live-test-helpers.js';
import { notificationsOf, notifyConsumer } from '../notifications/notify-test-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addPurity } from '../reference/reference-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { addOtherKarigar, type JobShop, jobVersion, makeReady, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';

const refused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });
const LOOSE = 'Two kemp stones are loose.';

describeDb('EP-20-S8 raise a problem on a job', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });

  const raise = (jobId: string, session: string, text = LOOSE) =>
    h.call('raiseProblem', { targetKind: 'job', targetId: jobId, text }, { session });
  const problems = async (s: JobShop) =>
    (
      await h.pool.query(
        `select p.code, p.target_kind, j.code as job_code, p.text, p.raised_by_name, p.raised_by_role, p.raised_at, p.status
           from problems p left join karigar_jobs j on j.id = p.job_id where p.shop_id = $1 order by p.code`,
        [s.shop.shopId],
      )
    ).rows;
  const jobRow = async (s: JobShop, code: string) =>
    (await h.pool.query('select status, stopped, version from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, code])).rows[0];
  /** A job Lakshmi has accepted and started. */
  const onBenchJob = async (s: JobShop) => {
    const jobId = await sendJob(h, s);
    await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, { session: s.karigar });
    await h.call('startJob', { jobId, version: 2 }, { session: s.karigar });
    return jobId;
  };

  it('S8 AC1: Lakshmi raises "Two kemp stones are loose." on an on_bench job; the problem is open and the job reads stopped', async () => {
    const s = await newJobShop(h);
    const jobId = await onBenchJob(s);
    const res = await raise(jobId, s.karigar, `  ${LOOSE}  `);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ ok: true, id: expect.stringMatching(/^PR-\d{3}$/) });
    expect(await problems(s)).toEqual([
      {
        code: res.body.id,
        target_kind: 'job',
        job_code: jobId,
        text: LOOSE,
        raised_by_name: 'Lakshmi Devi',
        raised_by_role: 'karigar',
        raised_at: SERVER_NOW,
        status: 'open',
      },
    ]);
    expect(await jobRow(s, jobId)).toMatchObject({ status: 'on_bench', stopped: true });
    const mine = await h.call('readMyJob', { jobId }, { session: s.karigar });
    expect(mine.body.job).toMatchObject({ status: 'on_bench', stopped: true });
  });

  it('S8 audit: problem_raised names the problem and the job, with the text and stopped true', async () => {
    const s = await newJobShop(h);
    const jobId = await onBenchJob(s);
    const res = await raise(jobId, s.karigar);
    const { rows } = await h.pool.query(
      `select entity_type, entity_id, reference, actor_name, actor_role, before_value, after_value
         from audit_entries where shop_id = $1 and kind = 'problem_raised'`,
      [s.shop.shopId],
    );
    expect(rows).toEqual([
      {
        entity_type: 'problem',
        entity_id: res.body.id,
        reference: jobId,
        actor_name: 'Lakshmi Devi',
        actor_role: 'karigar',
        // EP-24-S13: the entry keeps the state before; changed fields only, so the new keys read null before.
        before_value: { targetKind: null, targetId: null, text: null, stopped: false },
        after_value: { targetKind: 'job', targetId: jobId, text: LOOSE, stopped: true },
      },
    ]);
  });

  it('S8 AC2: "ok" (under 3 characters) is refused with "Say what is wrong." and nothing is stored', async () => {
    const s = await newJobShop(h);
    const jobId = await onBenchJob(s);
    for (const text of ['ok', '   ok   ', '']) {
      expect(await raise(jobId, s.karigar, text), JSON.stringify(text)).toEqual({
        status: 400,
        body: { code: 'validation', message: 'Say what is wrong.', field: 'text' },
      });
    }
    expect(await problems(s)).toEqual([]);
    expect(await jobRow(s, jobId)).toMatchObject({ stopped: false, version: 3 });
  });

  it('S8 AC3: on a stopped job Lakshmi and Rajesh Verma are both refused with the stopped sentence', async () => {
    const s = await newJobShop(h);
    const jobId = await onBenchJob(s);
    expect((await raise(jobId, s.karigar)).status).toBe(200);
    const version = await jobVersion(h, s, jobId);
    for (const session of [s.karigar, s.staff]) {
      expect(await h.call('markJobReady', { jobId, version }, { session })).toEqual(refused(JOB_MESSAGES.stopped));
      expect(await h.call('handOver', { jobId, version }, { session })).toEqual(refused(JOB_MESSAGES.stopped));
    }
    expect(await jobRow(s, jobId)).toMatchObject({ status: 'on_bench', stopped: true, version });
  });

  it('S8 AC5: a handed-over job is refused, a cancelled one too, and another karigar’s job answers not_found; nothing is stored', async () => {
    const s = await newJobShop(h);
    const vijay = await addOtherKarigar(h, s);
    const handed = await sendJob(h, s);
    await makeReady(h, s, handed);
    expect((await h.call('handOver', { jobId: handed, version: await jobVersion(h, s, handed) }, { session: s.karigar })).status).toBe(200);
    expect(await raise(handed, s.karigar)).toEqual(refused(JOB_MESSAGES.handedOver));
    const cancelled = await sendJob(h, s);
    expect((await h.call('cancelJob', { jobId: cancelled, version: 1, reason: 'Customer changed the design' }, { session: s.staff })).status).toBe(200);
    expect(await raise(cancelled, s.karigar)).toEqual(refused(JOB_MESSAGES.cancelled));
    const theirs = await onBenchJob(s);
    expect(await raise(theirs, vijay.session)).toEqual({ status: 404, body: { code: 'not_found', message: `Job ${theirs} was not found.` } });
    expect(await problems(s)).toEqual([]);
    expect(await jobRow(s, theirs)).toMatchObject({ stopped: false });
  });

  it('S8 rule: staff may raise a problem for the karigar; the problem names staff as raiser', async () => {
    const s = await newJobShop(h);
    const jobId = await onBenchJob(s);
    const res = await raise(jobId, s.staff);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await problems(s)).toMatchObject([{ raised_by_name: 'Rajesh Verma', raised_by_role: 'staff' }]);
  });
});

describeDb('EP-20-S8 AC4 the owner is told', () => {
  let h: LiveHarness;
  beforeAll(async () => {
    h = await startLiveHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('S8 AC4: Sanjay Seth’s stream gets the job change within about a second, and he gets the EP-11-S4 stopped notice', async () => {
    const rajesh = await h.user('Rajesh Verma', 'staff');
    const sanjay = await h.user('Sanjay Seth', 'owner');
    const vijay = await h.user('Vijay Kumar', 'karigar');
    await h.pool.query(`update karigars set name = 'Vijay Kumar' where shop_id = $1 and code = 'KG-VijayKumar'`, [h.shop.shopId]);
    await addPurity(h.pool, h.shop, { code: 'PUR-001', label: '22K', fineness: 916 });
    await addLedgerEntry(h.pool, h.shop, { kind: 'opening', deltaUnits: 8_125_800, note: 'Opening balance' });
    const sent = await h.call(
      'createOrderCopyAndJob',
      {
        title: 'Temple haram',
        brief: 'Kemp stones, set deep',
        qty: 1,
        purityId: 'PUR-001',
        targetGrossG: '80.0000',
        targetNetG: '72.0000',
        toleranceG: '0.5000',
        karigarId: 'KG-VijayKumar',
        dueDate: '2026-11-28',
        goldIssuedG: '81.0000',
      },
      rajesh.token,
    );
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const jobId = sent.body.id as string;
    expect((await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, vijay.token)).status).toBe(200);
    expect((await h.call('startJob', { jobId, version: 2 }, vijay.token)).status).toBe(200);
    const ownerStream = await h.connect(sanjay.token);
    const t0 = Date.now();
    const res = await h.call('raiseProblem', { targetKind: 'job', targetId: jobId, text: LOOSE }, vijay.token, { 'idempotency-key': 's8-ac4' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await ownerStream.waitFor(
      (m) => m.type === 'event' && m.event.name === 'Karigar job status changed' && m.event.entityId === jobId && m.event.entityVersion === 4,
      2_000,
    );
    expect(Date.now() - t0).toBeLessThan(1_000);
    await notifyConsumer(h.pool, manualClock('2026-11-21T10:00:00Z'), h.shop).drain();
    const notices = await notificationsOf(h.pool, h.shop, 'job_stopped');
    // One row per channel; every one is Sanjay's, naming Vijay, the job and his note.
    expect(notices.length).toBeGreaterThan(0);
    for (const n of notices) {
      expect({ to: n.recipient_user_id, entity: n.entity_id, variables: n.variables }, n.channel).toEqual({
        to: sanjay.id,
        entity: jobId,
        variables: { karigarName: 'Vijay Kumar', jobId, note: LOOSE },
      });
    }
  });
});
