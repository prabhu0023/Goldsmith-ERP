/**
 * EP-20-S6: Hand Over moves a ready job to handed_over and makes its parcel (BATCH-YYYY-NNN,
 * stage 1, open, incomplete, no weighings) in one transaction, with job_handed_over and
 * parcel_created. Staff and the owner may hand over for the karigar (user answer 3, decision 3b);
 * the audit actor is whoever pressed.
 */
import { JOB_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { addOtherKarigar, type JobShop, jobVersion, makeReady, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
const refused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });
interface ParcelRow {
  id: string;
  code: string;
  karigar_id: string;
  job_id: string | null;
  stage: number;
  status: string;
  verdict: string;
  arrived_at: Date | null;
  version: number;
}
describeDb('EP-20-S6 hand over a ready job and make its parcel', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const parcels = async (s: JobShop) =>
    (
      await h.pool.query<ParcelRow>(
        'select id, code, karigar_id, job_id, stage, status, verdict, arrived_at, version from parcels where shop_id = $1 order by code',
        [s.shop.shopId],
      )
    ).rows;
  const job = async (s: JobShop, code: string) =>
    (
      await h.pool.query<{ id: string; status: string; parcel_id: string | null; handed_over_at: Date | null }>(
        'select id, status, parcel_id, handed_over_at from karigar_jobs where shop_id = $1 and code = $2',
        [s.shop.shopId, code],
      )
    ).rows[0];
  const audits = async (s: JobShop) =>
    (
      await h.pool.query<{ kind: string; entity_type: string; entity_id: string; reference: string | null; actor_name: string; actor_role: string; before_value: unknown; after_value: unknown }>(
        `select kind, entity_type, entity_id, reference, actor_name, actor_role, before_value, after_value
           from audit_entries where shop_id = $1 and kind in ('job_handed_over', 'parcel_created') order by kind`,
        [s.shop.shopId],
      )
    ).rows;
  const handOver = async (s: JobShop, jobId: string, session: string, idempotencyKey?: string) =>
    h.call('handOver', { jobId, version: await jobVersion(h, s, jobId) }, { session, idempotencyKey });
  const readyJob = async (s: JobShop) => {
    const jobId = await sendJob(h, s);
    await makeReady(h, s, jobId);
    return jobId;
  };
  it('S6 AC1: Lakshmi hands over a ready job; it is handed_over and BATCH-2026-NNN is open at stage 1 with no weighings', async () => {
    const s = await newJobShop(h);
    const jobId = await readyJob(s);
    const res = await handOver(s, jobId, s.karigar);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ ok: true, id: expect.stringMatching(/^BATCH-2026-\d{3}$/) });
    const [parcel] = await parcels(s);
    const row = await job(s, jobId);
    expect(parcel).toMatchObject({
      code: res.body.id,
      karigar_id: s.karigarId,
      job_id: row.id,
      stage: 1,
      status: 'open',
      verdict: 'incomplete',
      arrived_at: SERVER_NOW,
      version: 1,
    });
    expect(row).toMatchObject({ status: 'handed_over', parcel_id: parcel.id, handed_over_at: SERVER_NOW });
    const weighings = await h.pool.query('select 1 from parcel_weighings where parcel_id = $1', [parcel.id]);
    expect(weighings.rows).toEqual([]);
    const mine = await h.call('readMyJob', { jobId }, { session: s.karigar });
    expect(mine.body.job).toMatchObject({ status: 'handed_over' });
  });
  it('S6 rule: each hand-over gets the next parcel code, without duplicates', async () => {
    const s = await newJobShop(h);
    const first = await handOver(s, await readyJob(s), s.karigar);
    const second = await handOver(s, await readyJob(s), s.karigar);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(first.body.id).not.toBe(second.body.id);
    expect((await parcels(s)).map((p) => p.code)).toEqual([first.body.id, second.body.id].sort());
  });
  it('S6 audit: job_handed_over (ready → handed_over, parcel id) and parcel_created, actor Lakshmi', async () => {
    const s = await newJobShop(h);
    const jobId = await readyJob(s);
    const res = await handOver(s, jobId, s.karigar);
    const parcelCode = res.body.id as string;
    expect(await audits(s)).toEqual([
      {
        kind: 'job_handed_over',
        entity_type: 'job',
        entity_id: jobId,
        reference: parcelCode,
        actor_name: 'Lakshmi Devi',
        actor_role: 'karigar',
        before_value: { status: 'ready', parcelId: null },
        after_value: { status: 'handed_over', parcelId: parcelCode },
      },
      {
        kind: 'parcel_created',
        entity_type: 'parcel',
        entity_id: parcelCode,
        reference: jobId,
        actor_name: 'Lakshmi Devi',
        actor_role: 'karigar',
        before_value: null,
        after_value: { stage: 1, status: 'open', verdict: 'incomplete', jobId },
      },
    ]);
  });
  it('S6 AC3: an on_bench job is refused with "Mark the job ready before handing it over." and no parcel is made', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, { session: s.karigar });
    await h.call('startJob', { jobId, version: 2 }, { session: s.karigar });
    expect(await handOver(s, jobId, s.karigar)).toEqual(refused('Mark the job ready before handing it over.'));
    expect(await parcels(s)).toEqual([]);
    expect((await job(s, jobId)).status).toBe('on_bench');
    expect(await audits(s)).toEqual([]);
  });
  it('S6 AC4: a stopped job is refused with the stopped sentence and no parcel is made', async () => {
    const s = await newJobShop(h);
    const jobId = await readyJob(s);
    await h.pool.query('update karigar_jobs set stopped = true where shop_id = $1 and code = $2', [s.shop.shopId, jobId]);
    expect(await handOver(s, jobId, s.karigar)).toEqual(refused('This job is stopped. Only the owner can start it again.'));
    expect(await parcels(s)).toEqual([]);
    expect((await job(s, jobId)).status).toBe('ready');
  });
  it('S6 rule: a cancelled job is refused, and a stale version is a conflict', async () => {
    const s = await newJobShop(h);
    const cancelled = await readyJob(s);
    await h.pool.query('update karigar_jobs set cancelled_at = now() where shop_id = $1 and code = $2', [s.shop.shopId, cancelled]);
    expect(await handOver(s, cancelled, s.karigar)).toEqual(refused(JOB_MESSAGES.cancelled));
    const jobId = await readyJob(s);
    const stale = await h.call('handOver', { jobId, version: (await jobVersion(h, s, jobId)) - 1 }, { session: s.karigar });
    expect(stale.status).toBe(409);
    expect(await parcels(s)).toEqual([]);
  });
  it('S6 AC5: the same Idempotency-Key twice makes one parcel and answers the same parcel id', async () => {
    const s = await newJobShop(h);
    const jobId = await readyJob(s);
    const version = await jobVersion(h, s, jobId);
    const first = await h.call('handOver', { jobId, version }, { session: s.karigar, idempotencyKey: 'hand-over-drop-1' });
    const second = await h.call('handOver', { jobId, version }, { session: s.karigar, idempotencyKey: 'hand-over-drop-1' });
    expect(first.status).toBe(200);
    expect(second).toEqual(first);
    expect(await parcels(s)).toHaveLength(1);
  });
  it('3b: staff hands over for the karigar, audit actor is staff', async () => {
    const s = await newJobShop(h);
    const jobId = await readyJob(s);
    const res = await handOver(s, jobId, s.staff);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await job(s, jobId)).status).toBe('handed_over');
    for (const entry of await audits(s)) expect(entry, entry.kind).toMatchObject({ actor_name: 'Rajesh Verma', actor_role: 'staff' });
    const [parcel] = await parcels(s);
    expect(parcel).toMatchObject({ code: res.body.id, karigar_id: s.karigarId });
  });
  it('3b: the owner may hand over too; a karigar on another karigar’s job gets not_found', async () => {
    const s = await newJobShop(h);
    const vijay = await addOtherKarigar(h, s);
    const jobId = await readyJob(s);
    expect(await handOver(s, jobId, vijay.session)).toEqual({ status: 404, body: { code: 'not_found', message: `Job ${jobId} was not found.` } });
    expect(await parcels(s)).toEqual([]);
    const res = await handOver(s, jobId, s.owner);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await audits(s)).map((a) => a.actor_role)).toEqual(['owner', 'owner']);
  });
});
