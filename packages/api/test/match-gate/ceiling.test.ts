/**
 * EP-23-S1: the ceiling the gate uses is the server's, from the scale registry, over every
 * weighing of the parcel and every tag weighing, as a whole count of 0.00005 g half-steps (G10).
 * A ceiling in a request body is never used.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addHandedParcel, newParcelShop, type ParcelShop, recordArrival, weighedParcel } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { PARCEL, pendant, seedTags, storedParcel } from './match-gate-helpers.js';

describeDb('EP-23-S1 the ceiling from the registry', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const verdict = async (s: ParcelShop, body: Record<string, unknown> = {}) => {
    const res = await h.call('readParcelVerdict', { parcelId: PARCEL, ...body }, { session: s.staff });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.verdict as { ceiling: { halfSteps: number; ceilingG: string; line: string; weighings: number } };
  };
  /** `count` tags on the Bench balance inserted by SQL. */
  const benchTags = async (s: ParcelShop, parcelId: string, count: number) => {
    await h.pool.query(
      `insert into pieces (shop_id, location_id, tag_no, name, gross_units, stone_units, status, parcel_id, scale_id)
       select $1, $2, 'TAG-' || (20000 + g), 'Bench piece', 10000, 0, 'draft', $3, $4 from generate_series(1, $5) g`,
      [s.shop.shopId, s.shop.locationId, parcelId, s.scaleIds['SC-BENCH'], count],
    );
  };

  it('S1 AC1: one Bench weighing and 12 Bench tags give 13 half-steps, 0.00065 g', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId);
    expect((await h.call('saveTag', pendant(), { session: s.staff })).status).toBe(200);
    expect((await verdict(s)).ceiling).toEqual({
      halfSteps: 13,
      ceilingG: '0.00065',
      line: '13 weighings × ½ × 0.0001 g = 0.00065 g',
      weighings: 13,
    });
    expect(await storedParcel(h, s)).toMatchObject({ ceiling_half_steps: 13, weighing_count: 13 });
  });

  it('S1 AC2: one Platform weighing and 300 Bench tags give 400 half-steps, 0.0200 g', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    const arrival = await recordArrival(h, s, PARCEL, { weighings: [{ scaleId: 'SC-PLAT', grossG: '485.5000', stoneG: '38.2000' }] });
    expect(arrival.status, JSON.stringify(arrival.body)).toBe(200);
    await benchTags(s, parcelId, 300);
    expect((await verdict(s)).ceiling).toEqual({
      halfSteps: 400,
      ceilingG: '0.0200',
      line: '300 × 0.00005 + 1 × 0.005 = 0.0200 g',
      weighings: 301,
    });
  });

  it('S1 AC3: 20 Bench trays and 300 Bench tags give 320 half-steps, 0.0160 g', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addHandedParcel(h, s);
    const trays = Array.from({ length: 20 }, () => ({ scaleId: 'SC-BENCH', grossG: '20.0000', stoneG: '1.0000' }));
    expect((await recordArrival(h, s, PARCEL, { weighings: trays })).status).toBe(200);
    await benchTags(s, parcelId, 300);
    expect((await verdict(s)).ceiling).toMatchObject({ halfSteps: 320, ceilingG: '0.0160', weighings: 320 });
  });

  it('S1 AC4: a ceiling or verdict sent in a tag save or a read is ignored; the stored ceiling stays the server’s', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId);
    const forged = { ceiling: { halfSteps: 99_999 }, halfSteps: 99_999, verdict: 'exact' };
    const res = await h.call('saveTag', { ...pendant(-1380), ...forged }, { session: s.staff });
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'TAG-9112' } });
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped', verdict: 'mismatch', ceiling_half_steps: 13 });
    expect((await verdict(s, forged)).ceiling.halfSteps).toBe(13);
  });
});
