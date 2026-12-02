/**
 * EP-24-S3 (and S1 AC1 for a parcel): staff raise a problem on a parcel through raiseProblem. The
 * problem is stored open with the raiser and the server time, the parcel stops with its first stop
 * time kept and its pieces untouched, and tag saves and release are refused. Short text, a
 * released parcel and a karigar are refused with nothing stored.
 */
import { PARCEL_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { checkAll, PARCEL, pieceStatuses, storedParcel, twelveTagged } from '../match-gate/match-gate-helpers.js';
import { addHandedParcel, addStaff, newParcelShop, refused, TAG_9108 } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { problemRow, problemsOf, raise, UNDER, validationRefusal } from './problem-test-helpers.js';
describeDb('EP-24-S3 staff raise a problem on a parcel', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S3 AC1, S1 AC1: Rajesh stops BATCH-2026-044 (open, 12 pieces); the problem is open, the parcel stopped, tag saves and release refused', async () => {
    const s = await newParcelShop(h);
    const parcelId = await twelveTagged(h, s);
    await checkAll(h, s, parcelId);
    const before = await storedParcel(h, s);
    const res = await h.call('raiseProblem', { targetKind: 'parcel', targetId: PARCEL, text: `  ${UNDER}  ` }, { session: s.staff });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ ok: true, id: expect.stringMatching(/^PR-\d{3}$/) });
    expect(await problemRow(h, s.shop, res.body.id as string)).toEqual({
      code: res.body.id,
      target_kind: 'parcel',
      parcel_code: PARCEL,
      job_code: null,
      tag_no: null,
      text: UNDER,
      raised_by: s.staffId,
      raised_by_name: 'Rajesh Verma',
      raised_by_role: 'staff',
      raised_at: SERVER_NOW,
      status: 'open',
      cleared_by: null,
      cleared_by_name: null,
      cleared_at: null,
    });
    const after = await storedParcel(h, s);
    expect(after).toMatchObject({ status: 'stopped', stopped_at: SERVER_NOW, version: before.version + 1 });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
    expect(await h.call('saveTag', { ...TAG_9108, tagNo: 'TAG-9199' }, { session: s.staff })).toEqual(refused(PARCEL_MESSAGES.stopped));
    expect(await h.call('releaseParcel', { parcelId: PARCEL, version: after.version }, { session: s.staff })).toEqual(
      refused(PARCEL_MESSAGES.stopped),
    );
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped', version: after.version });
  });
  it('S3 AC2: "ok" is refused with "Say what is wrong." and nothing is stored', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    const before = await storedParcel(h, s);
    for (const text of ['ok', '   ok   ', '']) expect(await raise(h, s.staff, 'parcel', PARCEL, text), JSON.stringify(text)).toEqual(validationRefusal);
    expect(await problemsOf(h, s.shop)).toEqual([]);
    expect(await storedParcel(h, s)).toEqual(before);
  });
  it('S3 AC4: Deepak raises on a parcel already stopped on a mismatch; the problem is stored, stopped_at keeps its first value', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s, -1380);
    const first = new Date('2026-11-21T08:15:00.000Z');
    await h.pool.query('update parcels set stopped_at = $3 where shop_id = $1 and code = $2', [s.shop.shopId, PARCEL, first]);
    const before = await storedParcel(h, s);
    expect(before.status).toBe('stopped');
    const deepak = await addStaff(h, s);
    const res = await raise(h, deepak.session, 'parcel', PARCEL, UNDER);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await problemRow(h, s.shop, res.body.id as string)).toMatchObject({ raised_by_name: 'Deepak Rao', status: 'open', parcel_code: PARCEL });
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped', stopped_at: first, version: before.version });
  });
  it('S3 AC5: a released parcel is refused with "This parcel has already been released." and nothing is stored', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s, PARCEL, { status: 'released' });
    expect(await raise(h, s.staff, 'parcel', PARCEL, UNDER)).toEqual(refused('This parcel has already been released.'));
    expect(await problemsOf(h, s.shop)).toEqual([]);
  });
  it('S3 rule: an unknown parcel answers not_found; a karigar is forbidden before anything is read', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    expect(await raise(h, s.staff, 'parcel', 'BATCH-2026-999', UNDER)).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Parcel BATCH-2026-999 was not found.' },
    });
    for (const id of [PARCEL, 'BATCH-2026-999']) {
      expect(await raise(h, s.karigar, 'parcel', id, UNDER)).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
      });
    }
    expect(await problemsOf(h, s.shop)).toEqual([]);
    expect((await storedParcel(h, s)).status).toBe('open');
  });
});
