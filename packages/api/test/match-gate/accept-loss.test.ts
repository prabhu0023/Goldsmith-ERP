/**
 * EP-23-S11: the owner releases a stopped mismatch with the loss booked and a reason, the only way
 * a mismatch reaches stock. The release effects of S8 run in the same transaction; nothing is
 * booked on the metal pool (G23).
 */
import { MATCH_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { auditOf, newParcelShop, type ParcelShop, refused, setParcelStatus } from '../parcels/parcel-test-helpers.js';
import { type Harness, newSession, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { expectExactlyOne, raceRuns, releaseTogether } from '../support/concurrency.js';
import {
  atVersion,
  entriesOf,
  linkJob,
  openProblem,
  PARCEL,
  pieceStatuses,
  releaseRow,
  stoppedParcel,
  storedParcel,
  twelveTagged,
} from './match-gate-helpers.js';
const REASON = 'kemp stones lost in setting';
describeDb('EP-23-S11 the owner accepts the loss with a reason', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const acceptLoss = (s: ParcelShop, reason = REASON, session = s.owner) => atVersion(h, s, 'ownerAcceptLoss', { reason }, session);
  const count = async (s: ParcelShop, table: string) =>
    (await h.pool.query<{ n: number }>(`select count(*)::int as n from ${table} where shop_id = $1`, [s.shop.shopId])).rows[0].n;
  it('S11 AC1 (epic AC5): "kemp stones lost in setting" releases BATCH-2026-044 with the loss 1380 and the reason, 12 pieces in stock', async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    expect(await acceptLoss(s)).toEqual({ status: 200, body: { ok: true } });
    expect(await releaseRow(h, s)).toMatchObject({
      status: 'released',
      stage: 3,
      resolution: 'loss_accepted',
      loss_units: 1380,
      loss_reason: REASON,
      gap_net_units: -1380,
      released_at: SERVER_NOW,
      released_by_name: 'Sanjay Seth',
    });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
    const moves = (await entriesOf(h, s, 'piece_state_changed')).filter((m) => m.operation === 'parcel_accept_loss');
    expect(moves).toHaveLength(12);
    for (const m of moves) expect(m).toMatchObject({ before: { status: 'with_owner' }, after: { status: 'in_stock' } });
  });
  it('S11 AC2: the reason "ok" is refused with "Say why this loss is acceptable. It is kept against your name." and nothing changes', async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    const before = await storedParcel(h, s);
    expect(await acceptLoss(s, 'ok')).toEqual(refused(MATCH_MESSAGES.lossReason));
    expect(await acceptLoss(s, '   ok   ')).toEqual(refused('Say why this loss is acceptable. It is kept against your name.'));
    expect(await storedParcel(h, s)).toEqual(before);
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
  });
  it('S11 AC3: a stopped parcel that now weighs up is refused with "This parcel does not have a loss to accept."', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    await setParcelStatus(h, s, PARCEL, 'stopped');
    expect(await acceptLoss(s)).toEqual(refused(MATCH_MESSAGES.noLossToAccept));
  });
  it('S11 AC4: Rajesh (staff) is refused with forbidden; an open raised problem is refused with "Clear the raised problem first."', async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    const staff = await acceptLoss(s, REASON, s.staff);
    expect(staff.status).toBe(403);
    expect(staff.body).toMatchObject({ code: 'forbidden', message: 'Only the owner can accept a loss.' });
    await openProblem(h, s);
    expect(await acceptLoss(s)).toEqual(refused(MATCH_MESSAGES.clearProblemFirst));
    expect(await releaseRow(h, s)).toMatchObject({ status: 'stopped', resolution: null });
  });
  it('S11 AC5: one loss_accepted entry names Sanjay, BATCH-2026-044, the gap, the ceiling and the reason, and the job was settled', async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    await linkJob(h, s, parcelId);
    expect((await acceptLoss(s)).status).toBe(200);
    const entries = (await auditOf(h, s, PARCEL)).filter((e) => e.kind === 'loss_accepted');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actor_name: 'Sanjay Seth',
      reference: PARCEL,
      before: { status: 'stopped', resolution: null },
      after: {
        status: 'released',
        resolution: 'loss_accepted',
        lossG: 1380,
        verdict: 'mismatch',
        grossGapG: -1380,
        stoneGapG: 0,
        netGapG: -1380,
        worstGapG: 1380,
        ceilingHalfSteps: 13,
        pieces: 12,
      },
    });
    const [withReason] = await entriesOf(h, s, 'loss_accepted');
    expect(withReason.reason).toBe(REASON);
    expect(await count(s, 'job_settlements')).toBe(1);
    expect(await entriesOf(h, s, 'job_settled')).toHaveLength(1);
  });
  it('S11 rule (G23): nothing is booked on the metal pool', async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    await linkJob(h, s, parcelId);
    const before = await count(s, 'pool_entries');
    expect((await acceptLoss(s)).status).toBe(200);
    expect(await count(s, 'pool_entries')).toBe(before);
  });
  it('S11 rule: an open parcel is refused with "Only a stopped parcel needs this."', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    expect(await acceptLoss(s)).toEqual(refused(MATCH_MESSAGES.onlyStoppedLoss));
  });
  it('EP-40-S7 AC4 concurrency: the owner on two sessions accepts the loss of a stopped parcel at one version; one wins, the other is a conflict or refused as no longer stopped, one loss_accepted entry', async () => {
    for (let run = 0; run < raceRuns(); run++) {
      const s = await newParcelShop(h);
      const parcelId = await stoppedParcel(h, s);
      // A shop has one live owner (users_one_live_owner), so the second call is the owner's second session.
      const { rows } = await h.pool.query<{ id: string }>(`select id from users where shop_id = $1 and role = 'owner'`, [s.shop.shopId]);
      const secondOwner = await newSession(h.pool, s.shop, rows[0].id);
      const version = (await storedParcel(h, s)).version;
      const accept = (session: string) => h.call('ownerAcceptLoss', { parcelId: PARCEL, version, reason: REASON }, { session });
      const { losers } = expectExactlyOne(await releaseTogether([() => accept(s.owner), () => accept(secondOwner)]));
      expect(losers).toHaveLength(1);
      if (losers[0].status === 409) expect(losers[0].body).toMatchObject({ code: 'conflict' });
      // The loser sees the released parcel: it is no longer stopped, so the stopped-only sentence (or, if the gate has no loss left, the no-loss one).
      else expect([refused(MATCH_MESSAGES.onlyStoppedLoss), refused(MATCH_MESSAGES.noLossToAccept)]).toContainEqual(losers[0]);
      expect((await auditOf(h, s, PARCEL)).filter((e) => e.kind === 'loss_accepted')).toHaveLength(1);
      expect(await releaseRow(h, s)).toMatchObject({ status: 'released', resolution: 'loss_accepted', loss_units: 1380 });
      expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
    }
  });
});
