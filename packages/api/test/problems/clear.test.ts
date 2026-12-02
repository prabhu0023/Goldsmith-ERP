/**
 * EP-24-S9: only the owner clears a problem (clearProblem). The problem is marked cleared with who and when and,
 * as the last open one, the target goes back where it was: a piece to its previous state, a job
 * unstopped, a parcel re-evaluated (an exact one reopens, a mismatch stays stopped for the owner's
 * ways out). Clearing a cleared problem changes nothing and writes nothing.
 */
import { MATCH_MESSAGES, unitsToGrams } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addOtherKarigar, type JobShop, jobVersion, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { atVersion, checkAll, PARCEL, pieceStatuses, stoppedParcel, storedParcel, twelveTagged } from '../match-gate/match-gate-helpers.js';
import { addCheck, addStaff, KINDS, newParcelShop, pieceVersion } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { clear, HALLMARK, LOOSE, pieceState, problemRow, raise, stockPiece, UNDER, userIdOf, writesOf } from './problem-test-helpers.js';
const ONLY_OWNER = { status: 403, body: { code: 'forbidden', message: 'Only the owner can clear a problem.' } };
describeDb('EP-24-S9 the owner clears a problem and the target goes back', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** Vijay Kumar's job, accepted (Gold received); returns its code and Vijay's session. */
  const vijayJob = async (s: JobShop) => {
    const vijay = await addOtherKarigar(h, s);
    const jobId = await sendJob(h, s, { karigarId: 'KG-VK' });
    const accepted = await h.call('acceptJob', { jobId, version: 1, confirmedDate: '2026-11-26' }, { session: vijay.session });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    return { jobId, vijay };
  };
  it('S9 AC1: Rajesh clearing directly is refused; Sanjay clears TAG-8802, which is in_stock again', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const raised = await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK);
    expect(raised.status, JSON.stringify(raised.body)).toBe(200);
    const code = raised.body.id as string;
    expect(await pieceState(h, s.shop, 'TAG-8802')).toMatchObject({ status: 'stopped', prev_status: 'in_stock' });
    expect(await clear(h, s.staff, code)).toEqual(ONLY_OWNER);
    expect(await problemRow(h, s.shop, code)).toMatchObject({ status: 'open', cleared_at: null });
    expect(await clear(h, s.owner, code)).toEqual({ status: 200, body: { ok: true } });
    expect(await problemRow(h, s.shop, code)).toMatchObject({
      status: 'cleared',
      cleared_by: await userIdOf(h, s.shop, 'Sanjay Seth'),
      cleared_by_name: 'Sanjay Seth',
      cleared_at: SERVER_NOW,
    });
    expect(await pieceState(h, s.shop, 'TAG-8802')).toMatchObject({ status: 'in_stock', prev_status: null });
  });
  it('S9 AC2: PR on MO-2026-118 is the only open one; once cleared the job is not stopped and Vijay can press "Working on it"', async () => {
    const s = await newJobShop(h);
    const { jobId, vijay } = await vijayJob(s);
    const raised = await raise(h, vijay.session, 'job', jobId, LOOSE);
    expect(raised.status, JSON.stringify(raised.body)).toBe(200);
    expect(await clear(h, s.owner, raised.body.id as string)).toEqual({ status: 200, body: { ok: true } });
    const { rows } = await h.pool.query('select stopped from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, jobId]);
    expect(rows[0].stopped).toBe(false);
    const start = await h.call('startJob', { jobId, version: await jobVersion(h, s, jobId) }, { session: vijay.session });
    expect(start.status, JSON.stringify(start.body)).toBe(200);
  });
  it('S9 AC3: a parcel stopped only by the problem and weighing exact reopens on the clear, and staff can release it', async () => {
    const s = await newParcelShop(h);
    const parcelId = await twelveTagged(h, s);
    await checkAll(h, s, parcelId);
    const raised = await raise(h, s.staff, 'parcel', PARCEL, UNDER);
    expect((await storedParcel(h, s)).status).toBe('stopped');
    expect(await clear(h, s.owner, raised.body.id as string)).toEqual({ status: 200, body: { ok: true } });
    expect((await storedParcel(h, s)).status).toBe('open');
    const release = await atVersion(h, s, 'releaseParcel', {}, s.staff);
    expect(release.status, JSON.stringify(release.body)).toBe(200);
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
  });
  it('S9 AC3: a mismatched parcel stays stopped on the clear, and the owner\'s way out (accept-loss) is open again', async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    const raised = await raise(h, s.staff, 'parcel', PARCEL, UNDER);
    expect(await atVersion(h, s, 'ownerAcceptLoss', { reason: 'kemp stones lost in setting' }, s.owner)).toMatchObject({
      status: 422,
      body: { message: MATCH_MESSAGES.clearProblemFirst },
    });
    expect(await clear(h, s.owner, raised.body.id as string)).toEqual({ status: 200, body: { ok: true } });
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped' });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
    const loss = await atVersion(h, s, 'ownerAcceptLoss', { reason: 'kemp stones lost in setting' }, s.owner);
    expect(loss.status, JSON.stringify(loss.body)).toBe(200);
  });
  it('S9 AC4: clearing a cleared problem again answers success and writes no audit entry and no event', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const code = (await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK)).body.id as string;
    expect((await clear(h, s.owner, code)).status).toBe(200);
    const before = await writesOf(h, s.shop);
    const piece = await pieceState(h, s.shop, 'TAG-8802');
    expect(await clear(h, s.owner, code)).toEqual({ status: 200, body: { ok: true } });
    expect(await writesOf(h, s.shop)).toEqual(before);
    expect(await pieceState(h, s.shop, 'TAG-8802')).toEqual(piece);
  });
  it('S9 AC5: a piece stopped from draft goes back to draft, not in_stock', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    const code = (await raise(h, s.staff, 'piece', 'TAG-9101', HALLMARK)).body.id as string;
    expect(await pieceState(h, s.shop, 'TAG-9101')).toMatchObject({ status: 'stopped', prev_status: 'draft' });
    expect((await clear(h, s.owner, code)).status).toBe(200);
    expect(await pieceState(h, s.shop, 'TAG-9101')).toMatchObject({ status: 'draft', prev_status: null });
  });
  it('S10 rule: a piece stopped with the owner, cleared after a re-check reopened its parcel, goes to draft and is released with the rest', async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    const code = (await raise(h, s.staff, 'piece', 'TAG-9105', HALLMARK)).body.id as string;
    expect(await pieceState(h, s.shop, 'TAG-9105')).toMatchObject({ status: 'stopped', prev_status: 'with_owner' });
    await addCheck(h, s, parcelId, 'TAG-9108');
    expect(await atVersion(h, s, 'ownerRecheckTag', { tagNo: 'TAG-9108' }, s.owner)).toEqual({ status: 200, body: { ok: true } });
    const retag = await h.call(
      'updateTag',
      {
        parcelId: PARCEL,
        tagNo: 'TAG-9108',
        kindId: KINDS.kada.code,
        name: 'Polki Kada',
        grossG: unitsToGrams(401_380),
        stoneG: '3.0000',
        scaleId: 'SC-BENCH',
        version: await pieceVersion(h, s, 'TAG-9108'),
      },
      { session: s.staff },
    );
    expect(retag).toEqual({ status: 200, body: { ok: true } });
    expect((await storedParcel(h, s)).status).toBe('open');
    expect((await clear(h, s.owner, code)).status).toBe(200);
    expect(await pieceState(h, s.shop, 'TAG-9105')).toMatchObject({ status: 'draft', prev_status: null });
    await checkAll(h, s, parcelId);
    const release = await atVersion(h, s, 'releaseParcel', {}, s.staff);
    expect(release.status, JSON.stringify(release.body)).toBe(200);
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
  });
  it('S9 rule: staff and a karigar are refused; an unknown problem is not_found; an empty id is a validation refusal', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const code = (await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK)).body.id as string;
    const deepak = await addStaff(h, s);
    for (const session of [s.staff, deepak.session, s.karigar]) expect(await clear(h, session, code)).toEqual(ONLY_OWNER);
    expect(await clear(h, s.owner, 'PR-999')).toEqual({ status: 404, body: { code: 'not_found', message: 'Problem PR-999 was not found.' } });
    expect(await clear(h, s.owner, '  ')).toMatchObject({ status: 400, body: { code: 'validation', field: 'problemId' } });
    expect(await problemRow(h, s.shop, code)).toMatchObject({ status: 'open' });
  });
});
