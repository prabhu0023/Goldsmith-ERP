/**
 * EP-23-S4, S5, S6: Release Parcel. An exact or last-digit parcel with every piece checked goes
 * into stock at the server's clock, by the caller, one piece_state_changed per piece and, for a
 * last-digit gap, one parcel_last_digit entry. The verdict is worked out again from the locked
 * rows, so a mismatch or an incomplete list is refused whatever the body says, for the owner too.
 */
import { MATCH_MESSAGES, PARCEL_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { manualClock } from '../jobs/job-test-helpers.js';
import { notificationsOf, notifyConsumer } from '../notifications/notify-test-helpers.js';
import { addCheck, auditOf, newParcelShop, type ParcelShop, refused, setParcelStatus, weighedParcel } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import {
  atVersion,
  checkAll,
  entriesOf,
  openProblem,
  outboxOf,
  PARCEL,
  pieceStatuses,
  releaseRow,
  seedTags,
  storedParcel,
  twelveTagged,
} from './match-gate-helpers.js';
describeDb('EP-23-S4, S5, S6 release a parcel into stock', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** BATCH-2026-044 with 12 tags at these gaps, every piece checked. */
  const checked = async (grossGap = 0, stoneGap = 0) => {
    const s = await newParcelShop(h);
    const parcelId = await twelveTagged(h, s, grossGap, stoneGap);
    await checkAll(h, s, parcelId);
    return { s, parcelId };
  };
  const release = (s: ParcelShop, session = s.staff, body: Record<string, unknown> = {}) => atVersion(h, s, 'releaseParcel', body, session);
  /** BATCH-2026-044 as seeded: 12 tags 0.1380 g short written by SQL, stopped, never evaluated. */
  const seededStopped = async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId, 12);
    await h.pool.query(`update pieces set gross_units = 453620, stone_units = 52000, status = 'with_owner' where parcel_id = $1 and tag_no = 'TAG-9112'`, [
      parcelId,
    ]);
    await h.pool.query(`update pieces set status = 'with_owner' where parcel_id = $1`, [parcelId]);
    await setParcelStatus(h, s, PARCEL, 'stopped');
    await checkAll(h, s, parcelId);
    return { s, parcelId };
  };
  it('S4 AC1: Rajesh releases an exact parcel: released at the server clock by him, 12 pieces in stock, one piece entry each and no parcel entry', async () => {
    const { s, parcelId } = await checked();
    expect(await release(s)).toEqual({ status: 200, body: { ok: true, id: PARCEL } });
    expect(await releaseRow(h, s)).toMatchObject({
      status: 'released',
      stage: 3,
      released_at: SERVER_NOW,
      released_by: s.staffId,
      released_by_name: 'Rajesh Verma',
      gap_net_units: 0,
    });
    expect(await storedParcel(h, s)).toMatchObject({ verdict: 'exact', worst_gap_units: 0 });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
    const moves = await entriesOf(h, s, 'piece_state_changed');
    expect(moves).toHaveLength(12);
    for (const m of moves) expect(m).toMatchObject({ operation: 'parcel_release', before: { status: 'draft' }, after: { status: 'in_stock' } });
    expect(moves.map((m) => m.entity_id).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `TAG-${9101 + i}`));
    const parcelKinds = (await auditOf(h, s, PARCEL)).map((e) => e.kind);
    expect(parcelKinds).not.toContain('parcel_last_digit');
    expect(parcelKinds).not.toContain('parcel_released');
    // EP-23-S4 AC4 (server): the release reaches the stock screen through EP-22's one parcel.released (FU-EP23-02).
    expect((await outboxOf(h, s, 'parcel.released')).map((e) => e.entity_id)).toEqual([PARCEL]);
    const { rows } = await h.pool.query<{ n: number }>('select count(*)::int as n from pieces where parcel_id = $1 and in_stock_at = $2', [parcelId, SERVER_NOW]);
    expect(rows[0].n).toBe(12);
  });
  it('S4 AC2: the release sends Sanjay nothing: no "Parcel stopped" event and no mismatch notice', async () => {
    const { s } = await checked();
    expect((await release(s)).status).toBe(200);
    expect(await outboxOf(h, s, 'parcel.stopped')).toEqual([]);
    await notifyConsumer(h.pool, manualClock(SERVER_NOW), s.shop).drain();
    expect(await notificationsOf(h.pool, s.shop, 'parcel_mismatch')).toEqual([]);
  });
  it('S4 AC3: with 11 of 12 pieces checked the release is refused with "Check every piece before releasing the parcel." and nothing changes', async () => {
    const s = await newParcelShop(h);
    const parcelId = await twelveTagged(h, s);
    for (let i = 1; i <= 11; i++) await addCheck(h, s, parcelId, `TAG-${9100 + i}`);
    const before = await storedParcel(h, s);
    expect(await release(s)).toEqual(refused(PARCEL_MESSAGES.checkEveryPiece));
    expect(await storedParcel(h, s)).toEqual(before);
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
    expect(await entriesOf(h, s, 'piece_state_changed')).toEqual([]);
  });
  it('S4 AC5: the same Idempotency-Key twice releases once and answers the first result; without a key the second is refused', async () => {
    const { s } = await checked();
    const version = (await storedParcel(h, s)).version;
    const call = (key?: string) => h.call('releaseParcel', { parcelId: PARCEL, version }, { session: s.staff, idempotencyKey: key });
    const first = await call('release-044');
    const second = await call('release-044');
    expect(first).toEqual({ status: 200, body: { ok: true, id: PARCEL } });
    expect(second).toEqual(first);
    expect(await entriesOf(h, s, 'piece_state_changed')).toHaveLength(12);
    expect(await call()).toEqual(refused(MATCH_MESSAGES.alreadyReleased));
    expect(await release(s)).toEqual(refused('This parcel has already been released.'));
  });
  it('S5 AC1, AC2: a -0.0004 g gap against 0.00065 g is released by Rajesh, with one parcel_last_digit entry holding the gaps and the ceiling', async () => {
    const { s, parcelId } = await checked(-4);
    expect(await storedParcel(h, s)).toMatchObject({ verdict: 'last_digit', ceiling_half_steps: 13 });
    expect(await release(s)).toEqual({ status: 200, body: { ok: true, id: PARCEL } });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
    const entries = (await auditOf(h, s, PARCEL)).filter((e) => e.kind === 'parcel_last_digit');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      reference: PARCEL,
      actor_name: 'Rajesh Verma',
      after: { status: 'released', verdict: 'last_digit', grossGapG: -4, stoneGapG: 0, netGapG: -4, worstGapG: 4, ceilingHalfSteps: 13, pieces: 12 },
    });
    expect(await releaseRow(h, s)).toMatchObject({ status: 'released', gap_net_units: -4 });
  });
  it('boundary over HTTP: at 13 half-steps a worst gap of 6 units (0.0006 g) is released and 7 units (0.0007 g) is refused', async () => {
    const six = await checked(6);
    expect(await release(six.s)).toEqual({ status: 200, body: { ok: true, id: PARCEL } });
    const seven = await checked(7);
    expect(await release(seven.s)).toEqual(refused('The weights do not agree. Only the owner can clear this.'));
    expect(await pieceStatuses(h, seven.s, seven.parcelId)).toEqual(Array(12).fill('with_owner'));
  });
  it('S6 AC1: the seeded stopped BATCH-2026-044, 0.1380 g short, is refused with the weights sentence and every piece stays out of stock', async () => {
    const { s, parcelId } = await seededStopped();
    expect(await release(s)).toEqual(refused(MATCH_MESSAGES.weightsDisagree));
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
    expect(await releaseRow(h, s)).toMatchObject({ status: 'stopped', released_at: null });
  });
  it('S6 AC2: with 11 of 12 items tagged the release is refused with "Tag every item on the list first."', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId);
    await checkAll(h, s, parcelId);
    expect(await release(s)).toEqual(refused(MATCH_MESSAGES.tagEveryItem));
  });
  it('S6 AC3: a body claiming verdict exact (and a ceiling) is ignored; the server\'s mismatch decides the refusal', async () => {
    const { s, parcelId } = await seededStopped();
    const forged = { verdict: 'exact', gapNetUnits: 0, ceilingHalfSteps: 100_000 };
    expect(await release(s, s.staff, forged)).toEqual(refused(MATCH_MESSAGES.weightsDisagree));
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
  });
  it('S6 AC4: Sanjay (owner) gets the same sentence: his way to stock for a mismatch is accept-loss', async () => {
    const { s } = await seededStopped();
    expect(await release(s, s.owner)).toEqual(refused(MATCH_MESSAGES.weightsDisagree));
  });
  it('a stopped parcel that weighs up (stopped on a raised problem) is refused with "This parcel is stopped. Only the owner can start it again."', async () => {
    const { s, parcelId } = await checked();
    await openProblem(h, s);
    expect(await release(s)).toEqual(refused(MATCH_MESSAGES.stopped));
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
  });
  it('EP-40-S3 AC5: the owner is refused too when the parcel is stopped on a raised problem; all 12 pieces stay draft', async () => {
    const { s, parcelId } = await checked();
    await openProblem(h, s);
    expect(await release(s, s.owner)).toEqual(refused(MATCH_MESSAGES.stopped));
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
  });
  it('a release at an old version is refused with conflict and nothing changes', async () => {
    const { s, parcelId } = await checked();
    const version = (await storedParcel(h, s)).version;
    const res = await h.call('releaseParcel', { parcelId: PARCEL, version: version - 1 }, { session: s.staff });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'conflict' });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
  });
  it('a karigar is refused with forbidden', async () => {
    const { s } = await checked();
    const res = await release(s, s.karigar);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden' });
  });
});
