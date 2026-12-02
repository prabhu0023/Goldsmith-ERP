/**
 * EP-23-S8: every release (staff release or the owner's accept-loss) moves the pieces to stock,
 * settles the parcel's job through settleJob and keeps the signed pure gold gap and release time
 * on the parcel, which is the karigar's gap history (no karigar_gaps table: the EP-16 scorecard
 * reads released parcels), all in the release transaction. Then "Karigar job status changed".
 */
import { JOB_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newParcelShop, type ParcelShop, refused } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import {
  addReleasedParcel,
  atVersion,
  checkAll,
  linkJob,
  outboxOf,
  PARCEL,
  pieceStatuses,
  releaseRow,
  stoppedParcel,
  storedParcel,
  twelveTagged,
} from './match-gate-helpers.js';
interface SettlementRow {
  issued_units: number;
  net_returned_units: number;
  loss_units: number;
  settled_at: Date;
  settled_by_name: string;
}
describeDb('EP-23-S8 settle the job and keep the gap on release', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const settlements = async (s: ParcelShop) =>
    (
      await h.pool.query<SettlementRow>(
        `select issued_units::int as issued_units, net_returned_units::int as net_returned_units, loss_units::int as loss_units, settled_at, settled_by_name
           from job_settlements where shop_id = $1`,
        [s.shop.shopId],
      )
    ).rows;
  const jobSettledAt = async (s: ParcelShop, code = 'MO-2026-118') =>
    (await h.pool.query<{ settled_at: Date | null }>('select settled_at from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, code]))
      .rows[0].settled_at;
  /** BATCH-2026-044 exact, every piece checked, for job MO-2026-118 when `job`. */
  const exactForJob = async (job = true) => {
    const s = await newParcelShop(h);
    const parcelId = await twelveTagged(h, s);
    if (job) await linkJob(h, s, parcelId);
    await checkAll(h, s, parcelId);
    return { s, parcelId };
  };
  it('S8 AC1: the release of a job parcel settles MO-2026-118 at the server clock and keeps gap 0 and the release time', async () => {
    const { s, parcelId } = await exactForJob();
    expect(await atVersion(h, s, 'releaseParcel', {}, s.staff)).toEqual({ status: 200, body: { ok: true, id: PARCEL } });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
    expect(await settlements(s)).toEqual([
      { issued_units: 4_473_000, net_returned_units: 4_473_000, loss_units: 0, settled_at: SERVER_NOW, settled_by_name: 'Rajesh Verma' },
    ]);
    expect(await jobSettledAt(s)).toEqual(SERVER_NOW);
    expect(await releaseRow(h, s)).toMatchObject({ status: 'released', gap_net_units: 0, released_at: SERVER_NOW });
  });
  it('S8 rule: the settled job is announced with "Karigar job status changed" (still handed over) after the settlement', async () => {
    const { s } = await exactForJob();
    expect((await atVersion(h, s, 'releaseParcel', {}, s.staff)).status).toBe(200);
    const events = await outboxOf(h, s, 'karigar_job.status_changed');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity_id: 'MO-2026-118', payload: { status: 'handed_over' } });
    const { rows } = await h.pool.query<{ version: number }>('select version from karigar_jobs where shop_id = $1 and code = $2', [
      s.shop.shopId,
      'MO-2026-118',
    ]);
    expect(events[0].entity_version).toBe(rows[0].version);
  });
  it('S8 AC2: accept-loss of BATCH-2026-044 keeps the gap -1380 and settles on the 12 pieces\' net, 447.1620 g', async () => {
    const s = await newParcelShop(h);
    const parcelId = await stoppedParcel(h, s);
    await linkJob(h, s, parcelId);
    const res = await atVersion(h, s, 'ownerAcceptLoss', { reason: 'kemp stones lost in setting' }, s.owner);
    expect(res, JSON.stringify(res.body)).toEqual({ status: 200, body: { ok: true } });
    expect(await releaseRow(h, s)).toMatchObject({ status: 'released', gap_net_units: -1380, released_at: SERVER_NOW });
    expect(await settlements(s)).toEqual([
      { issued_units: 4_473_000, net_returned_units: 4_471_620, loss_units: 1380, settled_at: SERVER_NOW, settled_by_name: 'Sanjay Seth' },
    ]);
  });
  it('S8 AC3: a job already settled refuses the release with "This job is already settled." and rolls all of it back', async () => {
    const { s, parcelId } = await exactForJob();
    const earlier = new Date('2026-11-20T08:00:00.000Z');
    await h.pool.query(`update karigar_jobs set settled_at = $2 where shop_id = $1 and code = 'MO-2026-118'`, [s.shop.shopId, earlier]);
    const before = await storedParcel(h, s);
    expect(await atVersion(h, s, 'releaseParcel', {}, s.staff)).toEqual(refused(JOB_MESSAGES.alreadySettled));
    expect(JOB_MESSAGES.alreadySettled).toBe('This job is already settled.');
    expect(await storedParcel(h, s)).toEqual(before);
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('draft'));
    expect(await releaseRow(h, s)).toMatchObject({ status: 'open', released_at: null });
    expect(await settlements(s)).toEqual([]);
    expect(await outboxOf(h, s, 'karigar_job.status_changed')).toEqual([]);
  });
  it('S8 AC4: a parcel with no job is released with no settlement, its gap and release time kept', async () => {
    const { s, parcelId } = await exactForJob(false);
    expect((await atVersion(h, s, 'releaseParcel', {}, s.staff)).status).toBe(200);
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
    expect(await settlements(s)).toEqual([]);
    expect(await releaseRow(h, s)).toMatchObject({ status: 'released', gap_net_units: 0, released_at: SERVER_NOW });
    expect(await outboxOf(h, s, 'karigar_job.status_changed')).toEqual([]);
  });
  it("S8 AC5: after the release Mahesh Soni's scorecard shows the new gap as the newest of his last six", async () => {
    const s = await newParcelShop(h);
    await addReleasedParcel(h, s, 'BATCH-2026-030', -280, new Date('2026-11-01T10:00:00Z'));
    await addReleasedParcel(h, s, 'BATCH-2026-031', -330, new Date('2026-11-05T10:00:00Z'));
    const parcelId = await twelveTagged(h, s, -4);
    await checkAll(h, s, parcelId);
    expect((await atVersion(h, s, 'releaseParcel', {}, s.staff)).status).toBe(200);
    const card = await h.call('readKarigarScorecard', { karigarId: 'KG-02' }, { session: s.owner });
    expect(card.status, JSON.stringify(card.body)).toBe(200);
    expect((card.body.scorecard as { lastGapsG: string[] }).lastGapsG).toEqual(['0.0004', '0.0330', '0.0280']);
  });
});
