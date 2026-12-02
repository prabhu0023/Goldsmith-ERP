/**
 * The live-delivery check (EP-37-S7 AC3): with at least 20 non-catch-up samples in the last
 * 15 minutes and a median over 1000 ms, checkLiveLatency raises live_latency; fewer samples, a
 * lower median, catch-up rows or older rows do not.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkLiveLatency } from '../../src/observability/live-latency.js';
import { describeDb, newShop, testPool } from '../db/db-test-helpers.js';
import { alertsOf, testRoute } from './alerts/alert-test-helpers.js';
const NOW = new Date('2026-11-21T10:00:00.000Z');
const MIN = 60_000;
const OPTIONS = { windowMinutes: 15, minSamples: 20 };
describeDb('EP-37-S7 AC3 live-latency median', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(4);
  });
  afterAll(async () => {
    await pool.end();
  });
  async function shopWith(values: number[], extra: { catchUp?: number[]; old?: number[] } = {}) {
    const shop = await newShop(pool, 'Live latency shop');
    const add = (valueMs: number, minutesAgo: number, catchUp: boolean) =>
      pool.query(
        `insert into client_timings (shop_id, at, type, service, role, event_name, seq, value_ms, catch_up)
         values ($1, $2, 'live_event', 'web', 'staff', 'Piece billed by one staff member', 1, $3, $4)`,
        [shop.shopId, new Date(NOW.getTime() - minutesAgo * MIN), valueMs, catchUp],
      );
    for (const [i, v] of values.entries()) await add(v, i % 14, false);
    for (const v of extra.catchUp ?? []) await add(v, 1, true);
    for (const v of extra.old ?? []) await add(v, 16, false);
    return shop;
  }
  const check = async (shop: { shopId: string }) => {
    const t = testRoute(pool, { now: () => NOW });
    const result = await checkLiveLatency(pool, shop.shopId, NOW, { route: t.route, ...OPTIONS });
    return { result, t };
  };
  it('a median of 1200 ms over 20 samples raises live_latency and emails the developer', async () => {
    const shop = await shopWith(Array.from({ length: 20 }, (_, i) => (i < 10 ? 1100 : 1300)));
    const { result, t } = await check(shop);
    expect(result).toMatchObject({ samples: 20, medianMs: 1200, alerted: true });
    const alerts = await alertsOf(pool, shop, 'live_latency');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ severity: 'normal', status: 'open', count: 1 });
    expect(alerts[0].message).toContain('1200 ms');
    expect(t.mails.sent.length).toBeGreaterThan(0);
    // A second check inside the group window adds to the count.
    await check(shop);
    expect((await alertsOf(pool, shop, 'live_latency')).map((a) => a.count)).toEqual([2]);
  });
  it('19 samples with a median of 1200 ms raise nothing', async () => {
    const shop = await shopWith(Array.from({ length: 19 }, () => 1200), { old: Array.from({ length: 5 }, () => 1200) });
    const { result } = await check(shop);
    expect(result).toMatchObject({ samples: 19, medianMs: 1200, alerted: false });
    expect(await alertsOf(pool, shop, 'live_latency')).toEqual([]);
  });
  it('a median of 900 ms over 20 samples raises nothing, and catch-up rows do not lift it', async () => {
    const shop = await shopWith(Array.from({ length: 20 }, () => 900), { catchUp: Array.from({ length: 30 }, () => 9000) });
    const { result } = await check(shop);
    expect(result).toMatchObject({ samples: 20, medianMs: 900, alerted: false });
    expect(await alertsOf(pool, shop, 'live_latency')).toEqual([]);
  });
});
