/**
 * EP-24-S5, S6 (and S1 AC1 for a job): a karigar raises a problem on his own job through the one
 * raiseProblem; staff and the owner may raise on any job. The problem row and the job's stopped
 * flag are written in one transaction, so the flag always equals "has an open problem". A karigar
 * on another karigar's job gets not_found; on a parcel or a piece, forbidden. Nothing is stored
 * for a refusal.
 */
import { JOB_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { addOtherKarigar, type JobShop, jobVersion, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { addParcel } from '../live/live-test-helpers.js';
import { type Harness, newSession, newUser, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { LOOSE, openCount, pieceState, problemRow, problemsOf, raise, stockPiece, validationRefusal } from './problem-test-helpers.js';
const refused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });
const FORBIDDEN = { status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } };
describeDb('EP-24-S5, S6 raise a problem on a job', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const jobRow = async (s: JobShop, code: string) =>
    (await h.pool.query('select status, stopped, version from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, code])).rows[0];
  /** A job the karigar has accepted and started (on_bench). */
  const onBench = async (s: JobShop) => {
    const jobId = await sendJob(h, s);
    await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, { session: s.karigar });
    await h.call('startJob', { jobId, version: 2 }, { session: s.karigar });
    return jobId;
  };
  it('S1 AC1, S5 AC1: the karigar stops his on_bench job; the row is kind job with only the job set, open, at the server clock', async () => {
    const s = await newJobShop(h);
    const jobId = await onBench(s);
    const text = `${LOOSE}. I need a replacement before I can finish.`;
    const res = await h.call('raiseProblem', { targetKind: 'job', targetId: jobId, text }, { session: s.karigar });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ ok: true, id: expect.stringMatching(/^PR-\d{3}$/) });
    expect(await problemRow(h, s.shop, res.body.id as string)).toEqual({
      code: res.body.id,
      target_kind: 'job',
      parcel_code: null,
      job_code: jobId,
      tag_no: null,
      text,
      raised_by: s.karigarUserId,
      raised_by_name: 'Lakshmi Devi',
      raised_by_role: 'karigar',
      raised_at: SERVER_NOW,
      status: 'open',
      cleared_by: null,
      cleared_by_name: null,
      cleared_at: null,
    });
    const { rows } = await h.pool.query('select parcel_id, piece_id from problems where shop_id = $1', [s.shop.shopId]);
    expect(rows).toEqual([{ parcel_id: null, piece_id: null }]);
    expect(await jobRow(s, jobId)).toMatchObject({ status: 'on_bench', stopped: true });
  });
  it('S5 AC2: on the stopped job "Gold received", "Working on it" and "Ready for checking" are refused with the job sentence', async () => {
    const s = await newJobShop(h);
    const sent = await sendJob(h, s);
    const bench = await onBench(s);
    for (const jobId of [sent, bench]) expect((await raise(h, s.karigar, 'job', jobId)).status).toBe(200);
    const stopped = refused(JOB_MESSAGES.stopped);
    const sentVersion = await jobVersion(h, s, sent);
    expect(await h.call('acceptJob', { jobId: sent, version: sentVersion, confirmedDate: '2026-11-26' }, { session: s.karigar })).toEqual(stopped);
    expect(await h.call('startJob', { jobId: sent, version: sentVersion }, { session: s.karigar })).toEqual(stopped);
    const benchVersion = await jobVersion(h, s, bench);
    expect(await h.call('markJobReady', { jobId: bench, version: benchVersion }, { session: s.karigar })).toEqual(stopped);
    expect(await jobRow(s, sent)).toMatchObject({ status: 'sent', stopped: true, version: sentVersion });
    expect(await jobRow(s, bench)).toMatchObject({ status: 'on_bench', stopped: true, version: benchVersion });
  });
  it('S5 AC3, AC4: Rajesh and Sanjay raise on the job with their roles; after every raise the flag equals "has an open problem"', async () => {
    const s = await newJobShop(h);
    const jobId = await onBench(s);
    const flagHolds = async () => {
      const { stopped } = await jobRow(s, jobId);
      expect(stopped).toBe((await openCount(h, s.shop, 'job', jobId)) > 0);
    };
    await flagHolds();
    for (const [session, name, role] of [
      [s.staff, 'Rajesh Verma', 'staff'],
      [s.owner, 'Sanjay Seth', 'owner'],
    ] as const) {
      const res = await raise(h, session, 'job', jobId);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(await problemRow(h, s.shop, res.body.id as string)).toMatchObject({ raised_by_name: name, raised_by_role: role, job_code: jobId });
      await flagHolds();
    }
    expect(await openCount(h, s.shop, 'job', jobId)).toBe(2);
  });
  it('S5 AC5: "no" is refused with "Say what is wrong." and the job is not stopped', async () => {
    const s = await newJobShop(h);
    const jobId = await onBench(s);
    expect(await raise(h, s.karigar, 'job', jobId, 'no')).toEqual(validationRefusal);
    expect(await jobRow(s, jobId)).toMatchObject({ stopped: false, version: 3 });
    expect(await problemsOf(h, s.shop)).toEqual([]);
  });
  it("S6 AC1: Vijay's problem on Lakshmi Devi's job answers not_found; nothing is stored and the job is unchanged", async () => {
    const s = await newJobShop(h);
    const vijay = await addOtherKarigar(h, s);
    const jobId = await onBench(s);
    const before = await jobRow(s, jobId);
    expect(await raise(h, vijay.session, 'job', jobId)).toEqual({ status: 404, body: { code: 'not_found', message: `Job ${jobId} was not found.` } });
    expect(await problemsOf(h, s.shop)).toEqual([]);
    expect(await jobRow(s, jobId)).toEqual(before);
  });
  it('S6 AC2, AC3: Vijay on a parcel or on a piece is forbidden; the parcel and the piece stay as they were', async () => {
    const s = await newJobShop(h);
    const vijay = await addOtherKarigar(h, s);
    await addParcel(h.pool, s.shop, 'BATCH-2026-044', vijay.karigarId);
    await stockPiece(h, s.shop, 'TAG-8802');
    const piece = await pieceState(h, s.shop, 'TAG-8802');
    expect(await raise(h, vijay.session, 'parcel', 'BATCH-2026-044')).toEqual(FORBIDDEN);
    expect(await raise(h, vijay.session, 'piece', 'TAG-8802')).toEqual(FORBIDDEN);
    expect(await problemsOf(h, s.shop)).toEqual([]);
    const { rows } = await h.pool.query(`select status from parcels where shop_id = $1 and code = 'BATCH-2026-044'`, [s.shop.shopId]);
    expect(rows[0].status).toBe('open');
    expect(await pieceState(h, s.shop, 'TAG-8802')).toEqual(piece);
  });
  it('S6 AC4: a karigar user whose karigar record has no job here gets not_found on any job', async () => {
    const s = await newJobShop(h);
    const jobId = await onBench(s);
    const karigarId = await addKarigar(h.pool, s.shop, 'KG-NEW');
    const session = await newSession(h.pool, s.shop, await newUser(h.pool, s.shop, { name: 'New karigar', role: 'karigar', karigarId }));
    for (const id of [jobId, 'MO-2026-999']) {
      expect(await raise(h, session, 'job', id)).toEqual({ status: 404, body: { code: 'not_found', message: `Job ${id} was not found.` } });
    }
    expect(await problemsOf(h, s.shop)).toEqual([]);
  });
});
