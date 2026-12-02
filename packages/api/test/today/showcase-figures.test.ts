/**
 * EP-31-S8: Read Showcase figures: pure gold on the floor and pieces you can sell, pieces held
 * back, pieces out today and gold out today, as counts and four-decimal gram strings. The day
 * starts at midnight Asia/Kolkata. The harness clock is 2026-11-21T10:00Z, 15:30 on 21 November.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newParcelShop, type ParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
describeDb('EP-31-S8 the showcase figures', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const figures = async (session: string) => {
    const res = await h.call('readShowcaseFigures', {}, { session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body;
  };
  /** Pieces in `status` with `count` copies of the same weights, tags from `first`; `soldAt` for billed ones. */
  const seed = async (s: ParcelShop, status: string, count: number, first: number, grossUnits: number, stoneUnits: number, soldAt?: string) =>
    h.pool.query(
      `insert into pieces (shop_id, location_id, tag_no, name, status, prev_status, gross_units, stone_units, in_stock_at, sold_at)
       select $1, $2, 'TAG-' || ($4 + g), 'Piece', $3, case when $3 = 'stopped' then 'in_stock' end, $5, $6,
              case when $3 in ('in_stock', 'billed') then timestamptz '2026-11-01T05:00:00Z' end, $7::timestamptz
         from generate_series(0, $8::int - 1) g`,
      [s.shop.shopId, s.shop.locationId, status, first, grossUnits, stoneUnits, soldAt ?? null, count],
    );
  it('AC1: 42 in-stock pieces carrying 18472000 units read "1847.2000" and 42', async () => {
    const s = await newParcelShop(h);
    await seed(s, 'in_stock', 1, 8841, 486_500, 70_600);
    await seed(s, 'in_stock', 40, 7001, 450_000, 10_000);
    await seed(s, 'in_stock', 1, 7099, 466_100, 10_000);
    expect(await figures(s.staff)).toEqual({
      ok: true,
      pureGoldOnFloorG: '1847.2000',
      sellableCount: 42,
      heldBackCount: 0,
      piecesOutTodayCount: 0,
      goldOutTodayG: '0.0000',
    });
  });
  it('AC2: 14 pieces in draft, with the owner or stopped are held back; billed and scrapped are not', async () => {
    const s = await newParcelShop(h);
    await seed(s, 'draft', 6, 9100, 400_000, 30_000);
    await seed(s, 'with_owner', 5, 9200, 400_000, 30_000);
    await seed(s, 'stopped', 3, 9300, 400_000, 30_000);
    await seed(s, 'billed', 2, 9400, 400_000, 30_000, '2026-11-01T05:00:00Z');
    await seed(s, 'scrapped', 4, 9500, 400_000, 30_000);
    const result = await figures(s.staff);
    expect(result).toMatchObject({ heldBackCount: 14, sellableCount: 0, pureGoldOnFloorG: '0.0000', piecesOutTodayCount: 0 });
  });
  it('AC3: 11 pieces billed since midnight with 2124000 units read 11 and "212.4000"', async () => {
    const s = await newParcelShop(h);
    await seed(s, 'billed', 10, 8000, 223_090, 30_000, '2026-11-21T06:00:00Z');
    await seed(s, 'billed', 1, 8010, 223_100, 30_000, '2026-11-21T09:59:00Z');
    expect(await figures(s.staff)).toMatchObject({ piecesOutTodayCount: 11, goldOutTodayG: '212.4000', sellableCount: 0, heldBackCount: 0 });
  });
  it('AC4: a stock-out at 23:50 the day before is not counted; one at 00:10 is', async () => {
    const s = await newParcelShop(h);
    // Shop midnight is 2026-11-20T18:30:00Z.
    await seed(s, 'billed', 1, 8100, 400_000, 30_000, '2026-11-20T18:20:00Z');
    await seed(s, 'billed', 1, 8200, 400_000, 30_000, '2026-11-20T18:40:00Z');
    expect(await figures(s.staff)).toMatchObject({ piecesOutTodayCount: 1, goldOutTodayG: '37.0000' });
  });
  it('AC5: the answer holds only counts and gram strings', async () => {
    const s = await newParcelShop(h);
    await seed(s, 'in_stock', 2, 8300, 400_000, 30_000);
    const body = (await figures(s.owner)) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['goldOutTodayG', 'heldBackCount', 'ok', 'piecesOutTodayCount', 'pureGoldOnFloorG', 'sellableCount']);
    expect(JSON.stringify(body)).not.toMatch(/price|rupee|INR|value/i);
    for (const key of ['pureGoldOnFloorG', 'goldOutTodayG']) expect(body[key]).toMatch(/^\d+\.\d{4}$/);
  });
  it('rule: a karigar is refused and gets no figure', async () => {
    const s = await newParcelShop(h);
    const res = await h.call('readShowcaseFigures', {}, { session: s.karigar });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ code: 'forbidden', message: 'A karigar can only work on their own jobs.' });
  });
});
