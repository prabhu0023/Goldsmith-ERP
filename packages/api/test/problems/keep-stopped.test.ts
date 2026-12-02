/**
 * EP-24-S10: clearing one problem never releases a target another problem still holds. The clear
 * counts the open problems left under the target's lock and restores only at 0, so a job's stopped
 * flag always equals "has an open problem", and two clears at once give one restore.
 */
import { JOB_MESSAGES, MATCH_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addOtherKarigar, type JobShop, jobVersion, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { atVersion, PARCEL, stoppedParcel, storedParcel } from '../match-gate/match-gate-helpers.js';
import { addStaff, newParcelShop, refused } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { releaseTogether } from '../support/concurrency.js';
import { clear, HALLMARK, LOOSE, openCount, pieceState, problemRow, raise, stockPiece, UNDER } from './problem-test-helpers.js';
describeDb('EP-24-S10 a target stays stopped while another problem is open', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const jobRow = async (s: JobShop, code: string) =>
    (await h.pool.query<{ stopped: boolean }>('select stopped from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, code])).rows[0];
  /** MO of Vijay Kumar, accepted, with one problem from Vijay and one from Rajesh. */
  const twoOnJob = async (s: JobShop) => {
    const vijay = await addOtherKarigar(h, s);
    const jobId = await sendJob(h, s, { karigarId: 'KG-VK' });
    expect((await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, { session: vijay.session })).status).toBe(200);
    const first = (await raise(h, vijay.session, 'job', jobId, LOOSE)).body.id as string;
    const second = (await raise(h, s.staff, 'job', jobId, 'Gold short for the second piece')).body.id as string;
    return { jobId, vijay, first, second };
  };
  const flagHolds = async (s: JobShop, jobId: string) =>
    expect((await jobRow(s, jobId)).stopped).toBe((await openCount(h, s.shop, 'job', jobId)) > 0);
  it("S10 AC1: two problems on the job; clearing Vijay's keeps it stopped and Working on it refused; clearing Rajesh's unstops it", async () => {
    const s = await newJobShop(h);
    const { jobId, vijay, first, second } = await twoOnJob(s);
    expect((await clear(h, s.owner, first)).status).toBe(200);
    expect(await jobRow(s, jobId)).toEqual({ stopped: true });
    await flagHolds(s, jobId);
    expect(await h.call('startJob', { jobId, version: await jobVersion(h, s, jobId) }, { session: vijay.session })).toEqual(
      refused(JOB_MESSAGES.stopped),
    );
    expect((await clear(h, s.owner, second)).status).toBe(200);
    expect(await jobRow(s, jobId)).toEqual({ stopped: false });
    await flagHolds(s, jobId);
    expect((await h.call('startJob', { jobId, version: await jobVersion(h, s, jobId) }, { session: vijay.session })).status).toBe(200);
  });
  it('S10 AC2: TAG-8802 with two problems stays stopped from in_stock after the first clear; the list shows the other one', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const deepak = await addStaff(h, s);
    const first = (await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK)).body.id as string;
    const second = (await raise(h, deepak.session, 'piece', 'TAG-8802', 'Clasp bent')).body.id as string;
    expect((await clear(h, s.owner, first)).status).toBe(200);
    expect(await pieceState(h, s.shop, 'TAG-8802')).toMatchObject({ status: 'stopped', prev_status: 'in_stock' });
    const list = await h.call('listOpenProblems', {}, { session: s.owner });
    expect((list.body.items as Array<{ id: string; text: string }>).map((p) => [p.id, p.text])).toEqual([[second, 'Clasp bent']]);
    expect((await clear(h, s.owner, second)).status).toBe(200);
    expect(await pieceState(h, s.shop, 'TAG-8802')).toMatchObject({ status: 'in_stock', prev_status: null });
  });
  it('S10 AC3: BATCH-2026-044 with two raised problems stays stopped after one clear, and accept-loss still refuses', async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    const first = (await raise(h, s.staff, 'parcel', PARCEL, UNDER)).body.id as string;
    await raise(h, s.staff, 'parcel', PARCEL, 'Hallmark missing on two kadas');
    expect((await clear(h, s.owner, first)).status).toBe(200);
    expect((await storedParcel(h, s)).status).toBe('stopped');
    expect(await atVersion(h, s, 'ownerAcceptLoss', { reason: 'kemp stones lost in setting' }, s.owner)).toEqual(
      refused(MATCH_MESSAGES.clearProblemFirst),
    );
  });
  it('S10 AC4: the last two problems on a job cleared at once: both succeed, the job ends unstopped once and the flag matches', async () => {
    const s = await newJobShop(h);
    const { jobId, first, second } = await twoOnJob(s);
    const results = await releaseTogether([() => clear(h, s.owner, first), () => clear(h, s.owner, second)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await jobRow(s, jobId)).toEqual({ stopped: false });
    await flagHolds(s, jobId);
    const { rows } = await h.pool.query<{ n: number }>(
      `select count(*)::int as n from audit_entries where shop_id = $1 and kind = 'problem_cleared' and after_value ->> 'stopped' = 'false'`,
      [s.shop.shopId],
    );
    expect(rows[0].n).toBe(1);
  });
  it('S9 rule: two clears of one problem at once give one clear and one no-op', async () => {
    const s = await newJobShop(h);
    const { jobId, first } = await twoOnJob(s);
    const results = await releaseTogether([() => clear(h, s.owner, first), () => clear(h, s.owner, first)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await problemRow(h, s.shop, first)).toMatchObject({ status: 'cleared' });
    const { rows } = await h.pool.query<{ n: number }>(
      `select count(*)::int as n from audit_entries where shop_id = $1 and kind = 'problem_cleared'`,
      [s.shop.shopId],
    );
    expect(rows[0].n).toBe(1);
    expect(await jobRow(s, jobId)).toEqual({ stopped: true });
  });
});
