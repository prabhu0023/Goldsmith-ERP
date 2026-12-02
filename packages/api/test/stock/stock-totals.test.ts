/**
 * Read Stock totals (EP-22-S10): the count of in-stock pieces and the sum of their pure gold,
 * summed over integer units in the database. 42 pieces whose pure gold is 18472000 units: TAG-8841
 * (41.5900 g), 40 pieces of 44.0000 g and one of 45.6100 g. Moves go through the fixture
 * operations (the EP-22 transition module); permissions are checked on the production app.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readStockTotals } from '../../src/stock/read-stock-totals.js';
import { describeDb } from '../db/db-test-helpers.js';
import { type DesignHarness, startDesignHarness } from '../designs/design-test-helpers.js';
import { addStockPiece, type StockHarness, startStockHarness } from './stock-test-helpers.js';
async function seedFloor(pool: StockHarness['pool'], shop: StockHarness['shop']): Promise<void> {
  await addStockPiece(pool, shop, { tagNo: 'TAG-8841', grossUnits: 486_500, stoneUnits: 70_600 });
  for (let n = 1; n <= 40; n += 1) await addStockPiece(pool, shop, { tagNo: `TAG-${7000 + n}`, grossUnits: 450_000, stoneUnits: 10_000 });
  await addStockPiece(pool, shop, { tagNo: 'TAG-7099', grossUnits: 466_100, stoneUnits: 10_000 });
}
describeDb('readStockTotals (EP-22-S10)', () => {
  describe('the sum', () => {
    let h: StockHarness;
    beforeAll(async () => {
      h = await startStockHarness({ handlers: { readStockTotals } });
      await seedFloor(h.pool, h.shop);
    });
    afterAll(async () => {
      await h?.close();
    });
    const totals = async () => {
      const res = await h.call('readStockTotals', {}, { session: h.session });
      expect(res.status).toBe(200);
      return res.body;
    };
    it('AC1: 42 pieces in stock with 18472000 units of pure gold read "1847.2000"', async () => {
      expect(await totals()).toEqual({ ok: true, inStockCount: 42, pureGoldG: '1847.2000' });
    });
    it('AC2: billing TAG-8841 (41.5900 g) leaves 41 pieces and "1805.6100"', async () => {
      expect((await h.call('sellPiece', { pieceId: 'TAG-8841' }, { session: h.deepak.session })).status).toBe(200);
      expect(await totals()).toEqual({ ok: true, inStockCount: 41, pureGoldG: '1805.6100' });
    });
    it('AC3: pieces in draft, with the owner, stopped, billed or scrapped are not counted', async () => {
      for (const [tagNo, status] of [
        ['TAG-9101', 'draft'],
        ['TAG-9102', 'with_owner'],
        ['TAG-9103', 'stopped'],
        ['TAG-9104', 'billed'],
        ['TAG-9105', 'scrapped'],
      ] as const) {
        await addStockPiece(h.pool, h.shop, { tagNo, status, inStockAt: new Date('2026-11-01T05:00:00Z') });
      }
      const moved = await h.call('movePieceState', { pieceIds: ['TAG-7001'], to: 'stopped', operation: 'raise_problem', reason: 'Stone loose' }, { session: h.session });
      expect(moved.status).toBe(200);
      expect(await totals()).toEqual({ ok: true, inStockCount: 40, pureGoldG: '1761.6100' });
    });
    it('AC4: the total equals the integer sum of gross minus stones over in-stock pieces, with no rounding', async () => {
      await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-9201', grossUnits: 123_457, stoneUnits: 1 });
      const { rows } = await h.pool.query<{ n: number; units: string }>(
        `select count(*)::int as n, sum(gross_units - stone_units)::text as units from pieces where shop_id = $1 and status = 'in_stock'`,
        [h.shop.shopId],
      );
      const units = Number(rows[0].units);
      expect(units).toBe(17_616_100 + 123_456);
      expect(await totals()).toEqual({ ok: true, inStockCount: rows[0].n, pureGoldG: '1773.9556' });
    });
  });
  describe('AC5: who may read it', () => {
    let h: DesignHarness;
    beforeAll(async () => {
      h = await startDesignHarness();
      await seedFloor(h.pool, h.shop);
    });
    afterAll(async () => {
      await h?.close();
    });
    it('staff and the owner get the same totals; a karigar is refused', async () => {
      const expected = { status: 200, body: { ok: true, inStockCount: 42, pureGoldG: '1847.2000' } };
      expect(await h.call('readStockTotals', {}, { session: h.owner })).toEqual(expected);
      expect(await h.call('readStockTotals', {}, { session: h.session })).toEqual(expected);
      expect(await h.call('readStockTotals', {}, { session: h.karigarSession })).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
      });
    });
    it('an empty shop reads 0 pieces and "0.0000"', async () => {
      await h.pool.query(`update pieces set status = 'billed', sold_at = now() where shop_id = $1`, [h.shop.shopId]);
      expect((await h.call('readStockTotals', {}, { session: h.owner })).body).toEqual({ ok: true, inStockCount: 0, pureGoldG: '0.0000' });
    });
  });
});
