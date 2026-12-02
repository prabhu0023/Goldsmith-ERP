/**
 * EP-23-S10: the owner points to one tag of a stopped parcel. Only that piece goes back to draft
 * (its check removed); Update Tag then takes a save of that piece only, and the save reopens the
 * parcel when it now weighs up or stops it again (and the owner is told again) when it does not.
 */
import { MATCH_MESSAGES, PARCEL_MESSAGES, unitsToGrams } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { manualClock } from '../jobs/job-test-helpers.js';
import { notificationsOf, notifyConsumer } from '../notifications/notify-test-helpers.js';
import {
  addCheck,
  addDraftPiece,
  addHandedParcel,
  KINDS,
  newParcelShop,
  type ParcelShop,
  pieceVersion,
  refused,
} from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import {
  atVersion,
  checkAll,
  entriesOf,
  openProblem,
  outboxOf,
  PARCEL,
  pieceStatuses,
  releaseRow,
  stoppedParcel,
  storedParcel,
} from './match-gate-helpers.js';
describeDb('EP-23-S10 the owner points to one tag to re-check', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const recheck = (s: ParcelShop, tagNo = 'TAG-9108', session = s.owner) => atVersion(h, s, 'ownerRecheckTag', { tagNo }, session);
  /** Update Tag of a seeded tag (40.0000 g gross, 3.0000 g stones) with this gross, at its version. */
  const retag = async (s: ParcelShop, tagNo: string, grossUnits: number) =>
    h.call(
      'updateTag',
      {
        parcelId: PARCEL,
        tagNo,
        kindId: KINDS.kada.code,
        name: 'Polki Kada',
        grossG: unitsToGrams(grossUnits),
        stoneG: '3.0000',
        scaleId: 'SC-BENCH',
        version: await pieceVersion(h, s, tagNo),
      },
      { session: s.staff },
    );
  const idOf = async (s: ParcelShop, tagNo: string) =>
    (await h.pool.query<{ id: string }>('select id from pieces where shop_id = $1 and tag_no = $2', [s.shop.shopId, tagNo])).rows[0].id;
  const statusOf = (statuses: string[], tagNo: string) => statuses[Number(tagNo.slice(-2)) - 1];
  /** BATCH-2026-044 stopped 0.1380 g short with TAG-9108 checked, then pointed to for a re-check. */
  const rechecking = async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    await addCheck(h, s, parcelId, 'TAG-9108');
    const res = await recheck(s);
    expect(res, JSON.stringify(res.body)).toEqual({ status: 200, body: { ok: true } });
    return { s, parcelId };
  };
  it('S10 AC1: TAG-9108 returns to draft with its check cleared, the other 11 stay with the owner, and the request is audited', async () => {
    const { s, parcelId } = await rechecking();
    expect(await releaseRow(h, s)).toMatchObject({ status: 'stopped', resolution: 'rechecking', recheck_piece_id: await idOf(s, 'TAG-9108') });
    const statuses = await pieceStatuses(h, s, parcelId);
    expect(statusOf(statuses, 'TAG-9108')).toBe('draft');
    expect(statuses.filter((st) => st === 'with_owner')).toHaveLength(11);
    const { rows } = await h.pool.query<{ n: number }>('select count(*)::int as n from parcel_qc_ticks where parcel_id = $1', [parcelId]);
    expect(rows[0].n).toBe(0);
    const [entry, ...more] = await entriesOf(h, s, 'tag_recheck_requested');
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      entity_id: 'TAG-9108',
      reference: PARCEL,
      before: { resolution: null, status: 'with_owner', checked: true },
      after: { resolution: 'rechecking', status: 'draft', checked: false, grossG: 400_000, stoneG: 30_000 },
    });
    const moves = (await entriesOf(h, s, 'piece_state_changed')).filter((m) => m.after?.operation === 'parcel_recheck');
    expect(moves.map((m) => m.entity_id)).toEqual(['TAG-9108']);
    const saved = await outboxOf(h, s, 'tag.saved');
    expect(saved.at(-1)).toMatchObject({ entity_id: 'TAG-9108', entity_version: await pieceVersion(h, s, 'TAG-9108') });
  });
  it('S10 AC2: a save of TAG-9107 is refused with the stopped sentence; a save of TAG-9108 is accepted', async () => {
    const { s } = await rechecking();
    expect(await retag(s, 'TAG-9107', 400_000)).toEqual(refused(PARCEL_MESSAGES.stopped));
    expect(await retag(s, 'TAG-9108', 400_000)).toEqual({ status: 200, body: { ok: true } });
  });
  it('S10 AC3: TAG-9108 re-typed so the parcel weighs up reopens it; staff check TAG-9108 and release', async () => {
    const { s, parcelId } = await rechecking();
    expect(await retag(s, 'TAG-9108', 401_380)).toEqual({ status: 200, body: { ok: true } });
    expect(await releaseRow(h, s)).toMatchObject({ status: 'open', resolution: null, recheck_piece_id: null });
    expect(await storedParcel(h, s)).toMatchObject({ verdict: 'exact' });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
    await checkAll(h, s, parcelId);
    expect(await atVersion(h, s, 'releaseParcel', {}, s.staff)).toEqual({ status: 200, body: { ok: true, id: PARCEL } });
  });
  it('S10 AC4: TAG-9108 re-typed and still short stops the parcel again: resolution empty, TAG-9108 with the owner, Sanjay told again', async () => {
    const { s, parcelId } = await rechecking();
    const consumer = notifyConsumer(h.pool, manualClock(SERVER_NOW), s.shop);
    await consumer.drain();
    const first = (await notificationsOf(h.pool, s.shop, 'parcel_mismatch')).length;
    expect(first).toBeGreaterThan(0);
    expect(await retag(s, 'TAG-9108', 400_500)).toEqual({ status: 200, body: { ok: true } });
    expect(await releaseRow(h, s)).toMatchObject({ status: 'stopped', resolution: null, recheck_piece_id: null });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
    expect(await outboxOf(h, s, 'parcel.stopped')).toHaveLength(2);
    await consumer.drain();
    expect((await notificationsOf(h.pool, s.shop, 'parcel_mismatch')).length).toBeGreaterThan(first);
  });
  it('S10 AC5: TAG-8841 of another parcel is refused with "TAG-8841 is not in this parcel."; staff are forbidden; an open problem is refused', async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    const other = await addHandedParcel(h, s, 'BATCH-2026-045');
    await addDraftPiece(h, s, other, 'TAG-8841');
    expect(await recheck(s, 'TAG-8841')).toEqual(refused('TAG-8841 is not in this parcel.'));
    const staff = await recheck(s, 'TAG-9108', s.staff);
    expect(staff.status).toBe(403);
    expect(staff.body).toMatchObject({ code: 'forbidden', message: 'Only the owner can send a tag back for re-checking.' });
    await openProblem(h, s, parcelId);
    expect(await recheck(s)).toEqual(refused(MATCH_MESSAGES.clearProblemFirst));
    expect(await releaseRow(h, s)).toMatchObject({ resolution: null, recheck_piece_id: null });
  });
  it('S10 rule: an open parcel is refused with "Only a stopped parcel can have a tag re-checked."', async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    await h.pool.query(`update parcels set status = 'open' where shop_id = $1 and code = $2`, [s.shop.shopId, PARCEL]);
    expect(await recheck(s)).toEqual(refused(MATCH_MESSAGES.onlyStoppedRecheck));
  });
  it('S10 concurrency: a re-check and an accept-loss at one version give one success and one refusal', async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    const version = (await storedParcel(h, s)).version;
    const results = await releaseTogether([
      () => h.call('ownerRecheckTag', { parcelId: PARCEL, version, tagNo: 'TAG-9108' }, { session: s.owner }),
      () => h.call('ownerAcceptLoss', { parcelId: PARCEL, version, reason: 'kemp stones lost in setting' }, { session: s.owner }),
    ]);
    const { losers } = expectExactlyOne(results);
    expect([409, 422]).toContain(losers[0].status);
    if (results[0].status === 200) expect(losers[0].body).toMatchObject({ code: 'conflict' });
    else expect(losers[0]).toEqual(refused(MATCH_MESSAGES.onlyStoppedRecheck));
  });
});
