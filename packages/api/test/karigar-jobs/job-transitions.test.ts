/**
 * The job state order and the stopped guard (EP-19-S6): accept with a confirmed date, start and
 * mark ready, each with a version check and an audit entry. Staff or the owner may record a step
 * for the karigar (decision 3b); another karigar's job answers not_found. Hand-over is internal
 * (handOverJob) and runs here through a test caller.
 */
import { JOB_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { loadShopContext } from '../../src/db/shop-context.js';
import { handOverJob } from '../../src/karigar-jobs/hand-over-job.js';
import { runInTransaction } from '../../src/pipeline/operation-transaction.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addParcel } from '../live/live-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import { addOtherKarigar, jobAudits, type JobShop, jobVersion, newJobShop, sendJob } from './job-api-helpers.js';

const refused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });

describeDb('EP-19-S6 the job state order and the stopped guard', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 16 });
  });
  afterAll(async () => {
    await h?.close();
  });

  const move = async (s: JobShop, op: string, jobId: string, extra: Record<string, unknown> = {}, session = s.karigar) =>
    h.call(op, { jobId, version: await jobVersion(h, s, jobId), ...extra }, { session });
  const accept = (s: JobShop, jobId: string, session?: string) => move(s, 'acceptJob', jobId, { confirmedDate: '2026-11-26' }, session);
  const status = async (s: JobShop, jobId: string) =>
    (await h.pool.query<{ status: string }>('select status from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, jobId])).rows[0].status;

  /** handOverJob in a transaction of its own, as the EP-20 hand-over will call it. */
  const handOver = async (s: JobShop, jobCode: string, parcelCode: string) => {
    const shop = await loadShopContext(h.pool, s.shop.shopId);
    const ctx = { by: { id: s.ownerId, name: 'Sanjay Seth', role: 'owner' as const }, at: SERVER_NOW, shop };
    return runInTransaction(h.pool, (tx) => handOverJob(tx, ctx, { jobCode, parcelCode }), () => {});
  };

  it('AC1: Lakshmi accepts with confirmed date 26 Nov 2026; a second accept is refused', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    expect(await accept(s, jobId)).toEqual({ status: 200, body: { ok: true } });
    const read = await h.call('readJob', { jobId }, { session: s.staff });
    expect(read.body.job).toMatchObject({ status: 'accepted', confirmedDate: '2026-11-26', agreedDate: '2026-11-26', version: 2 });
    expect(await accept(s, jobId)).toEqual(refused('This job has already been accepted.'));
    const audit = (await jobAudits(h, s)).find((a) => a.kind === 'job_accepted');
    expect(audit).toMatchObject({
      entity_id: jobId,
      actor_name: 'Lakshmi Devi',
      actor_role: 'karigar',
      before_value: { status: 'sent', confirmedDate: null },
      after_value: { status: 'accepted', confirmedDate: '2026-11-26' },
    });
  });

  it('AC1 rule: a confirmed date before today is refused', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    expect(await move(s, 'acceptJob', jobId, { confirmedDate: '2026-11-20' })).toEqual({
      status: 400,
      body: { code: 'validation', field: 'confirmedDate', message: 'Pick a date from today on.' },
    });
    expect(await status(s, jobId)).toBe('sent');
  });

  it('AC2: each move out of order is refused with its sentence', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    expect(await move(s, 'startJob', jobId)).toEqual(refused('Accept the job first.'));
    await accept(s, jobId);
    expect(await move(s, 'markJobReady', jobId)).toEqual(refused('Mark it as being worked on first.'));
    expect(await move(s, 'startJob', jobId, { benchNote: 'Wax model done' })).toEqual({ status: 200, body: { ok: true } });
    const parcel = await addParcel(h.pool, s.shop, 'BATCH-2026-901', s.karigarId);
    expect(parcel).toBeTruthy();
    await expect(handOver(s, jobId, 'BATCH-2026-901')).rejects.toThrow('Mark the job ready before handing it over.');
    expect(await status(s, jobId)).toBe('on_bench');
    expect(await move(s, 'markJobReady', jobId)).toEqual({ status: 200, body: { ok: true } });
    await handOver(s, jobId, 'BATCH-2026-901');
    expect(await status(s, jobId)).toBe('handed_over');
    expect((await jobAudits(h, s)).map((a) => a.kind)).toEqual(
      expect.arrayContaining(['order_copy_job_created', 'job_accepted', 'job_started', 'job_marked_ready', 'job_handed_over']),
    );
    const started = (await jobAudits(h, s)).find((a) => a.kind === 'job_started');
    expect(started).toMatchObject({ before_value: { status: 'accepted', benchNote: null }, after_value: { status: 'on_bench', benchNote: 'Wax model done' } });
  });

  it('AC3: a stopped job refuses start, mark ready and hand over, and nothing changes', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    await accept(s, jobId);
    await h.pool.query('update karigar_jobs set stopped = true where shop_id = $1 and code = $2', [s.shop.shopId, jobId]);
    const version = await jobVersion(h, s, jobId);
    expect(await move(s, 'startJob', jobId)).toEqual(refused('This job is stopped. Only the owner can start it again.'));
    await h.pool.query(`update karigar_jobs set status = 'on_bench' where shop_id = $1 and code = $2`, [s.shop.shopId, jobId]);
    expect(await move(s, 'markJobReady', jobId)).toEqual(refused(JOB_MESSAGES.stopped));
    await h.pool.query(`update karigar_jobs set status = 'ready' where shop_id = $1 and code = $2`, [s.shop.shopId, jobId]);
    await addParcel(h.pool, s.shop, 'BATCH-2026-902', s.karigarId);
    await expect(handOver(s, jobId, 'BATCH-2026-902')).rejects.toThrow(JOB_MESSAGES.stopped);
    expect(await status(s, jobId)).toBe('ready');
    expect(await jobVersion(h, s, jobId)).toBe(version + 2);
    // Every entry is at the fixed server time, so compare the kinds without their order.
    expect((await jobAudits(h, s)).map((a) => a.kind).sort()).toEqual(['job_accepted', 'order_copy_job_created']);
  });

  it('AC4: Vijay Kumar moving a KG-LD job gets not_found and nothing changes', async () => {
    const s = await newJobShop(h);
    const vijay = await addOtherKarigar(h, s);
    const jobId = await sendJob(h, s);
    expect(await accept(s, jobId, vijay.session)).toEqual({ status: 404, body: { code: 'not_found', message: `Job ${jobId} was not found.` } });
    expect(await status(s, jobId)).toBe('sent');
    expect(await jobVersion(h, s, jobId)).toBe(1);
  });

  it('decision 3b: staff and the owner record the steps for the karigar, and the audit actor is who pressed', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    expect(await accept(s, jobId, s.staff)).toEqual({ status: 200, body: { ok: true } });
    expect(await move(s, 'startJob', jobId, {}, s.owner)).toEqual({ status: 200, body: { ok: true } });
    expect(await move(s, 'markJobReady', jobId, {}, s.staff)).toEqual({ status: 200, body: { ok: true } });
    const actors = (await jobAudits(h, s)).filter((a) => a.kind !== 'order_copy_job_created').map((a) => [a.kind, a.actor_name, a.actor_role]);
    expect(actors).toEqual(
      expect.arrayContaining([
        ['job_accepted', 'Rajesh Verma', 'staff'],
        ['job_started', 'Sanjay Seth', 'owner'],
        ['job_marked_ready', 'Rajesh Verma', 'staff'],
      ]),
    );
    expect(await status(s, jobId)).toBe('ready');
  });

  it('AC5: two changes with the same version, one commits and the other gets the conflict', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    const body = { jobId, version: 1, confirmedDate: '2026-11-26' };
    const results = await releaseTogether([
      () => h.call('acceptJob', body, { session: s.karigar }),
      () => h.call('acceptJob', body, { session: s.staff }),
    ]);
    const { losers } = expectExactlyOne(results);
    expect(losers[0]).toMatchObject({ status: 409, body: { code: 'conflict' } });
    expect((await jobAudits(h, s)).filter((a) => a.kind === 'job_accepted')).toHaveLength(1);
    expect(await h.call('startJob', { jobId, version: 1 }, { session: s.karigar })).toMatchObject({ status: 409, body: { code: 'conflict' } });
    expect(await status(s, jobId)).toBe('accepted');
  });

  it('a cancelled job cannot move', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    await h.pool.query('update karigar_jobs set cancelled_at = now() where shop_id = $1 and code = $2', [s.shop.shopId, jobId]);
    expect(await accept(s, jobId)).toEqual(refused('This job was cancelled.'));
  });

  it('handOverJob refuses to run outside a transaction', async () => {
    const s = await newJobShop(h);
    const shop = await loadShopContext(h.pool, s.shop.shopId);
    const client = await h.pool.connect();
    try {
      await expect(
        handOverJob({ client, afterCommit: () => {} }, { by: { id: s.ownerId, name: 'Sanjay Seth', role: 'owner' }, at: SERVER_NOW, shop }, {
          jobCode: 'MO-2026-001',
          parcelCode: 'BATCH-2026-903',
        }),
      ).rejects.toThrow('handOverJob must run inside a transaction');
    } finally {
      client.release();
    }
  });
});
