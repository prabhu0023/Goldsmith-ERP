/**
 * Stock reads at 5,000 pieces (EP-22-S3 AC4, S4 AC4, S10 performance): the first page of List
 * Pieces and a search answer in under 2 seconds, a later page loads by cursor, and Read Stock
 * totals answers in under 500 ms, through the production app over HTTP.
 */
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
const PIECES = 5000;
describeDb('stock reads at 5,000 pieces (EP-22-S3 AC4, S4 AC4, S10)', () => {
  let h: UsersHarness;
  beforeAll(async () => {
    h = await startUsersHarness();
    await h.pool.query(
      `insert into pieces (shop_id, location_id, tag_no, name, collection, huid, gross_units, stone_units, status, in_stock_at)
       select $1, $2, 'TAG-' || lpad(g::text, 4, '0') || '-' || lpad((g * 7 % 10000)::text, 4, '0'),
              'Stock piece ' || g, case when g % 10 = 0 then 'Festive Bridal 2026' end, 'HU' || lpad(g::text, 4, '0'),
              400000 + g, 10000 + g % 100, 'in_stock', timestamptz '2026-01-01Z' + g * interval '1 minute'
         from generate_series(1, ${PIECES}) g`,
      [h.shop.shopId, h.shop.locationId],
    );
    await h.pool.query('analyze pieces');
  }, 60_000);
  afterAll(async () => {
    await h?.close();
  });
  const timed = async (op: string, body: unknown) => {
    const start = performance.now();
    const res = await h.call(op, body, { session: h.session });
    return { res, ms: performance.now() - start };
  };
  it('S3 AC4: the first page answers in under 2 seconds and later pages load by cursor', async () => {
    const first = await timed('listPieces', {});
    expect(first.res.status).toBe(200);
    expect(first.ms).toBeLessThan(2000);
    expect(first.res.body.counts).toMatchObject({ canSell: PIECES });
    const firstItems = first.res.body.items as Array<{ tagNo: string; inStockAt: string }>;
    expect(firstItems).toHaveLength(50);
    expect(firstItems[0].tagNo).toBe('TAG-5000-5000');
    const second = await timed('listPieces', { cursor: first.res.body.nextCursor });
    expect(second.res.status).toBe(200);
    expect(second.ms).toBeLessThan(2000);
    const secondItems = second.res.body.items as Array<{ inStockAt: string }>;
    expect(secondItems).toHaveLength(50);
    expect(secondItems[0].inStockAt < firstItems[49].inStockAt).toBe(true);
  }, 30_000);
  it('S4 AC4: a search over 5,000 pieces answers in under 2 seconds', async () => {
    for (const q of ['4321', 'hu1234', 'bridal']) {
      const { res, ms } = await timed('listPieces', { q });
      expect(res.status, q).toBe(200);
      expect(ms, q).toBeLessThan(2000);
      expect((res.body.items as unknown[]).length, q).toBeGreaterThan(0);
    }
  }, 30_000);
  it('S10: Read Stock totals answers in under 500 ms and equals the integer sum', async () => {
    const { res, ms } = await timed('readStockTotals', {});
    expect(res.status).toBe(200);
    expect(ms).toBeLessThan(500);
    const { rows } = await h.pool.query<{ pure: string }>(
      `select sum(gross_units - stone_units)::text as pure from pieces where shop_id = $1 and status = 'in_stock'`,
      [h.shop.shopId],
    );
    const units = Number(rows[0].pure);
    expect(res.body).toEqual({
      ok: true,
      inStockCount: PIECES,
      pureGoldG: `${Math.trunc(units / 10000)}.${String(units % 10000).padStart(4, '0')}`,
    });
  }, 30_000);
});
