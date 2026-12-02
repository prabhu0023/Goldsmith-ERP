/**
 * EP-20-S1: every karigar read and write is filtered by the karigar record linked to the session
 * user, and every karigar response is an allow-list (epic acceptance criteria 1 and 6). Lakshmi
 * Devi is KG-LD, Vijay Kumar KG-VK.
 */
import { refusalFor } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addOtherKarigar, type JobShop, jobVersion, makeReady, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
/** The answer for a job the caller may not see, the same as for a job that does not exist. */
const notFound = (code: string) => ({ status: 404, body: { code: 'not_found', message: `Job ${code} was not found.` } });
/** Field names a karigar response must never carry (S1 AC4). */
const FORBIDDEN_KEY = /price|margin|invoice|customer|lead|stock/i;
/** Every key in a JSON value, at any depth. */
function keysIn(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) keysIn(v, out);
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysIn(v, out);
    }
  }
  return out;
}
describeDb('EP-20-S1 karigar filter and allow-list', () => {
  let h: Harness;
  let s: JobShop;
  let vijay: Awaited<ReturnType<typeof addOtherKarigar>>;
  let lakshmiJob: string;
  let vijayJob: string;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
    s = await newJobShop(h);
    vijay = await addOtherKarigar(h, s);
    lakshmiJob = await sendJob(h, s);
    vijayJob = await sendJob(h, s, { karigarId: 'KG-VK', title: 'Temple haram' });
    await makeReady(h, s, lakshmiJob);
  });
  afterAll(async () => {
    await h?.close();
  });
  const jobRow = async (code: string) =>
    (
      await h.pool.query<{ status: string; version: number; parcel_id: string | null }>(
        'select status, version, parcel_id from karigar_jobs where shop_id = $1 and code = $2',
        [s.shop.shopId, code],
      )
    ).rows[0];
  const parcelCount = async () =>
    (await h.pool.query<{ n: number }>('select count(*)::int as n from parcels where shop_id = $1', [s.shop.shopId])).rows[0].n;
  it("S1 AC1: Vijay reading Lakshmi's job gets not_found, the same answer as for a job that does not exist", async () => {
    const theirs = await h.call('readMyJob', { jobId: lakshmiJob }, { session: vijay.session });
    const unknown = await h.call('readMyJob', { jobId: 'MO-2026-999' }, { session: vijay.session });
    expect(theirs).toEqual(notFound(lakshmiJob));
    expect(unknown).toEqual(notFound('MO-2026-999'));
    const own = await h.call('readMyJob', { jobId: vijayJob }, { session: vijay.session });
    expect(own.status).toBe(200);
  });
  it("S1 AC2: Vijay writing to Lakshmi's job gets not_found and nothing changes", async () => {
    const version = await jobVersion(h, s, lakshmiJob);
    /** Every karigar write on a job. */
    const writes: Array<[string, Record<string, unknown>]> = [
      ['handOver', { jobId: lakshmiJob, version }],
      ['updateJobNote', { jobId: lakshmiJob, version, benchNote: 'Kemp stones set deep as asked' }],
      ['raiseProblem', { targetKind: 'job', targetId: lakshmiJob, text: 'Two kemp stones are loose.' }],
    ];
    const before = await jobRow(lakshmiJob);
    const parcels = await parcelCount();
    for (const [op, input] of writes) {
      expect(await h.call(op, input, { session: vijay.session, idempotencyKey: `s1-ac2-${op}` }), op).toEqual(notFound(lakshmiJob));
    }
    expect(await jobRow(lakshmiJob)).toEqual(before);
    expect(await parcelCount()).toBe(parcels);
    const problems = await h.pool.query('select 1 from problems where shop_id = $1', [s.shop.shopId]);
    expect(problems.rows).toEqual([]);
    // Media (createAttachment on another karigar's job) is test/files/attachments.test.ts "S10 AC2".
  });
  it('S1 AC3: a karigar user with no linked karigar record cannot be stored, so the empty answer is unreachable (FU-EP20-04)', async () => {
    await expect(
      h.pool.query(
        `insert into users (shop_id, name, phone, email, role, status, karigar_id)
         values ($1, 'No Record', '9000000099', 'no.record@example.test', 'karigar', 'active', null)`,
        [s.shop.shopId],
      ),
    ).rejects.toThrow();
  });
  it('S1 AC4, S3 AC3: no karigar response carries a price, margin, invoice, customer, lead, stock or another karigar field', async () => {
    const version = await jobVersion(h, s, lakshmiJob);
    // A job of her own to raise the problem on, so the hand-over is not stopped.
    const spareJob = await sendJob(h, s);
    /** Every karigar-callable operation with a body. */
    const calls: Array<[string, Record<string, unknown>]> = [
      ['listMyJobs', {}],
      ['readMyJob', { jobId: lakshmiJob }],
      ['readMyBench', {}],
      ['readGoldWithKarigar', { karigarId: s.karigarCode }],
      ['readMyKarigarProfile', {}],
      ['updateJobNote', { jobId: lakshmiJob, version, benchNote: 'Kemp stones set deep as asked' }],
      ['handOver', { jobId: lakshmiJob, version: version + 1 }],
      ['raiseProblem', { targetKind: 'job', targetId: spareJob, text: 'Two kemp stones are loose.' }],
    ];
    for (const [op, input] of calls) {
      const res = await h.call(op, input, { session: s.karigar, idempotencyKey: `s1-ac4-${op}` });
      expect(res.status, `${op}: ${JSON.stringify(res.body)}`).toBe(200);
      for (const key of keysIn(res.body)) expect(FORBIDDEN_KEY.test(key), `${op} has field ${key}`).toBe(false);
      const text = JSON.stringify(res.body);
      for (const other of ['KG-VK', 'Vijay Kumar', vijayJob, 'Temple haram']) expect(text.includes(other), `${op} shows ${other}`).toBe(false);
    }
  });
  it('S1 AC5: staff and the owner calling listMyJobs or readMyBench are refused with the permission error', async () => {
    for (const op of ['listMyJobs', 'readMyBench'] as const) {
      for (const session of [s.staff, s.owner]) {
        const res = await h.call(op, {}, { session });
        expect(res, op).toEqual({ status: 403, body: { code: 'forbidden', message: refusalFor(op) } });
      }
    }
  });
  it('S1 rule: the karigar id comes from the session, never from the request', async () => {
    const res = await h.call('readMyBench', { karigarId: 'KG-VK' }, { session: s.karigar });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(vijayJob);
  });
});
