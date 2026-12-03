/** EP-32-S11: Read Ageing alert: gold in stock longer than the threshold, no default threshold. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import type { Harness } from '../support/api-harness.js';
import { addInStock, badgesOf, newDecisionsShop, queueOf, setRule, startDecisionsHarness } from './decisions-test-helpers.js';

describeDb('EP-32-S11 gold sitting too long', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = (s: Awaited<ReturnType<typeof newDecisionsShop>>) => h.call('readAgeingAlert', {}, { session: s.owner });

  it('AC1: 6 Temple-style pieces of 1964000 units, oldest 108 days, with a 90 day threshold', async () => {
    const s = await newDecisionsShop(h);
    await setRule(h, s, 'ageingThresholdDays', 90);
    const days = [108, 100, 95, 95, 92, 91];
    for (const [i, d] of days.entries()) {
      await addInStock(h, s, `TAG-A${i}`, { style: 'Temple', inStockDaysAgo: d, grossUnits: i === 5 ? 1_964_000 - 5 * 327_000 : 327_000, stoneUnits: 0 });
    }
    await addInStock(h, s, 'TAG-NEW', { style: 'Kundan', inStockDaysAgo: 10 });
    const { alert } = (await read(s)).body as { alert: Record<string, unknown> };
    expect(alert).toMatchObject({
      thresholdDays: 90,
      pieceCount: 6,
      pureGoldG: '196.4000',
      mostlyStyle: 'Temple',
      oldestDays: 108,
      pieceIds: ['TAG-A0', 'TAG-A1', 'TAG-A2', 'TAG-A3', 'TAG-A4', 'TAG-A5'],
      title: '196.4000 g of gold has not moved in 90 days',
      detail: '6 pieces, mostly Temple style · tied up on the floor · oldest is 108 days',
    });
    // Both buttons carry the route and the pieces (S11 AC2, AC3).
    expect(alert.actions).toEqual([
      { kind: 'push', label: 'Push on WhatsApp', route: 'broadcast', params: { pieceIds: 'TAG-A0,TAG-A1,TAG-A2,TAG-A3,TAG-A4,TAG-A5' } },
      { kind: 'melt', label: 'Melt and remake', route: 'scrap-decision', params: { pieceIds: 'TAG-A0,TAG-A1,TAG-A2,TAG-A3,TAG-A4,TAG-A5' } },
    ]);
  });

  it('AC4: no threshold set means no alert, however old the stock', async () => {
    const s = await newDecisionsShop(h);
    await addInStock(h, s, 'TAG-1', { inStockDaysAgo: 400 });
    expect((await read(s)).body).toEqual({ ok: true, alert: null });
  });

  it('AC4: nothing older than the threshold means no alert', async () => {
    const s = await newDecisionsShop(h);
    await setRule(h, s, 'ageingThresholdDays', 90);
    await addInStock(h, s, 'TAG-1', { inStockDaysAgo: 30 });
    expect((await read(s)).body).toEqual({ ok: true, alert: null });
  });

  it('boundary: exactly the threshold in Kolkata calendar days is not counted, one more is', async () => {
    const s = await newDecisionsShop(h);
    await setRule(h, s, 'ageingThresholdDays', 90);
    await addInStock(h, s, 'TAG-90', { inStockDaysAgo: 90 });
    expect((await read(s)).body).toEqual({ ok: true, alert: null });
    await addInStock(h, s, 'TAG-91', { inStockDaysAgo: 91 });
    expect((await read(s)).body).toMatchObject({ alert: { pieceCount: 1, pieceIds: ['TAG-91'], oldestDays: 91 } });
  });

  it('AC5: a piece sold or scrapped drops out and the total falls by its pure gold', async () => {
    const s = await newDecisionsShop(h);
    await setRule(h, s, 'ageingThresholdDays', 90);
    await addInStock(h, s, 'TAG-1', { inStockDaysAgo: 100, grossUnits: 500_000, stoneUnits: 0 });
    await addInStock(h, s, 'TAG-2', { inStockDaysAgo: 100, grossUnits: 250_000, stoneUnits: 0 });
    await addInStock(h, s, 'TAG-3', { inStockDaysAgo: 100, grossUnits: 100_000, stoneUnits: 0 });
    expect((await read(s)).body).toMatchObject({ alert: { pieceCount: 3, pureGoldG: '85.0000' } });
    await h.pool.query(`update pieces set status = 'billed' where shop_id = $1 and tag_no = 'TAG-2'`, [s.shop.shopId]);
    await h.pool.query(`update pieces set status = 'scrapped' where shop_id = $1 and tag_no = 'TAG-3'`, [s.shop.shopId]);
    expect((await read(s)).body).toMatchObject({ alert: { pieceCount: 1, pureGoldG: '50.0000' } });
  });

  it('with no style on the aged pieces the phrase "mostly" is left out; ties go by style name', async () => {
    const s = await newDecisionsShop(h);
    await setRule(h, s, 'ageingThresholdDays', 10);
    await addInStock(h, s, 'TAG-1', { inStockDaysAgo: 20 });
    expect((await read(s)).body).toMatchObject({ alert: { mostlyStyle: null, detail: '1 piece · tied up on the floor · oldest is 20 days' } });
    await addInStock(h, s, 'TAG-2', { inStockDaysAgo: 20, style: 'Temple' });
    await addInStock(h, s, 'TAG-3', { inStockDaysAgo: 20, style: 'Kundan' });
    expect((await read(s)).body).toMatchObject({ alert: { mostlyStyle: 'Kundan' } });
  });

  it('the alert is not part of the queue counts or the badge', async () => {
    const s = await newDecisionsShop(h);
    await setRule(h, s, 'ageingThresholdDays', 90);
    await addInStock(h, s, 'TAG-1', { inStockDaysAgo: 100 });
    expect((await read(s)).body.alert).not.toBeNull();
    expect(await queueOf(h, s)).toMatchObject({ cards: [], total: 0 });
    expect((await badgesOf(h, s)).decisions).toBe(0);
  });
});
