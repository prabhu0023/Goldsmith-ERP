/**
 * EP-23-S13 (G4): Read Karigar recent gaps, the "Is this like him?" panel. The karigar's last six
 * released parcels other than this one, newest first, from released parcels (the EP-16 scorecard's
 * source), the gold issued on the job and today's gap against his usual. Owner only.
 */
import { MATCH_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addHandedParcel, newParcelShop, type ParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addReleasedParcel, atVersion, checkAll, linkJob, outboxOf, PARCEL, stoppedParcel, twelveTagged } from './match-gate-helpers.js';
/** Mahesh Soni's six earlier gaps, newest first (S13 AC1): 28, 33, 30, 29, 35 and 31 mg short. */
const SIX = [-280, -330, -300, -290, -350, -310];
const day = (d: number) => new Date(Date.UTC(2026, 10, d, 10, 0, 0));
describeDb('EP-23-S13 the karigar\'s recent gaps', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = (s: ParcelShop, parcelId = PARCEL, session = s.owner) => h.call('readKarigarRecentGaps', { parcelId }, { session });
  /** Six released parcels (and an older seventh) of KG-02, Kundan and Polki, and BATCH-2026-044 stopped for MO-2026-118. */
  const withHistory = async () => {
    const s = await newParcelShop(h);
    await addReleasedParcel(h, s, 'BATCH-2026-020', -900, day(1));
    for (const [i, gap] of SIX.entries()) await addReleasedParcel(h, s, `BATCH-2026-03${i}`, gap, day(19 - i));
    for (const [position, specialty] of ['Kundan', 'Polki'].entries()) {
      await h.pool.query('insert into karigar_specialties (shop_id, karigar_id, specialty, position) values ($1, $2, $3, $4)', [
        s.shop.shopId,
        s.karigarId,
        specialty,
        position + 1,
      ]);
    }
    const parcelId = await stoppedParcel(h, s);
    await linkJob(h, s, parcelId);
    return { s, parcelId };
  };
  it('S13 AC1: Sanjay sees Mahesh Soni\'s six gaps newest first with mg labels, "Kundan and Polki" and 447.3000 g issued', async () => {
    const { s } = await withHistory();
    const res = await read(s);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      karigar: { id: 'KG-02', name: 'Mahesh Soni', specialty: 'Kundan and Polki' },
      goldIssuedG: '447.3000',
      todayUnits: -1380,
      todayMg: '138 mg',
    });
    const gaps = res.body.gaps as Array<{ parcelId: string; gapUnits: number; gapG: string; gapMg: string; releasedAt: string }>;
    expect(gaps.map((g) => g.gapMg)).toEqual(['28 mg', '33 mg', '30 mg', '29 mg', '35 mg', '31 mg']);
    expect(gaps.map((g) => g.gapUnits)).toEqual(SIX);
    expect(gaps[0]).toEqual({ parcelId: 'BATCH-2026-030', gapUnits: -280, gapG: '-0.0280', gapMg: '28 mg', releasedAt: day(19).toISOString() });
  });
  it('S13 AC2: today\'s 138 mg against his usual 31 mg reads "Today: 138 mg — over four times his usual." and "not his normal"', async () => {
    const { s } = await withHistory();
    const res = await read(s);
    expect(res.body.usual).toEqual({ line: 'Today: 138 mg — over four times his usual.', notHisNormal: true });
    expect(MATCH_MESSAGES.notHisNormal).toBe('This is not his normal polishing loss.');
  });
  it('S13 AC3: a karigar with no released parcel reads "No earlier parcels to compare with."', async () => {
    const s = await newParcelShop(h);
    await stoppedParcel(h, s);
    const res = await read(s);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ gaps: [], goldIssuedG: null, usual: { line: 'No earlier parcels to compare with.', notHisNormal: false } });
  });
  it('S13 AC4: Rajesh (staff) is refused with forbidden', async () => {
    const { s } = await withHistory();
    const res = await read(s, PARCEL, s.staff);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', message: "Only the owner can see a karigar's recent gaps." });
  });
  it('S13 AC5: a KG-02 job parcel released while the panel is open tells the owner\'s screens, and the refetch shows its gap first', async () => {
    const s = await newParcelShop(h);
    await addReleasedParcel(h, s, 'BATCH-2026-030', -280, day(10));
    const open = await addHandedParcel(h, s, 'BATCH-2026-047', { status: 'stopped' });
    await h.pool.query('update parcels set gap_net_units = -1380 where id = $1', [open]);
    expect(((await read(s, 'BATCH-2026-047')).body.gaps as unknown[]).length).toBe(1);
    const parcelId = await twelveTagged(h, s, -4);
    await linkJob(h, s, parcelId);
    await checkAll(h, s, parcelId);
    expect((await atVersion(h, s, 'releaseParcel', {}, s.staff)).status).toBe(200);
    const [event] = await outboxOf(h, s, 'karigar_job.status_changed');
    expect(event.audience.channels).toEqual(expect.arrayContaining(['role:owner']));
    const gaps = (await read(s, 'BATCH-2026-047')).body.gaps as Array<{ parcelId: string; gapMg: string }>;
    expect(gaps.map((g) => g.parcelId)).toEqual([PARCEL, 'BATCH-2026-030']);
    expect(gaps[0].gapMg).toBe('0.4 mg');
  });
  it('an unknown parcel is not_found', async () => {
    const s = await newParcelShop(h);
    expect((await read(s, 'BATCH-2026-999')).status).toBe(404);
  });
});
