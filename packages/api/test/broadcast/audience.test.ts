/**
 * Count Audience (EP-34-S2) over HTTP as Rajesh Verma: opted-in customers are reachable, active
 * customers who are not opted in are skipped, an erased customer is in neither, a consent change
 * shows on the next read, and 5,000 customers answer in under two seconds. Numbers only.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addGroup, addNamed, type BroadcastHarness, startBroadcastHarness } from './broadcast-test-helpers.js';
import { resolveAudience } from '../../src/broadcast/audience.js';

describeDb('Count Audience (EP-34-S2)', () => {
  let h: BroadcastHarness;
  beforeAll(async () => {
    h = await startBroadcastHarness();
  }, 60_000);
  afterAll(async () => {
    await h?.close();
  });
  const count = (audience?: string) => h.asStaff('countAudience', audience === undefined ? {} : { audience });
  const numbers = (body: Record<string, unknown>, audience: string) =>
    (body.audiences as Array<{ audience: string; reachable: number; skipped: number }>).find((a) => a.audience === audience);

  it('AC1: 90 active VIP Bridal customers of whom 86 are opted in are 86 reachable and 4 skipped', async () => {
    await addGroup(h, 'VIP Bridal', { optedIn: 86, notOptedIn: 4 });
    await addGroup(h, 'High net worth', { optedIn: 142, notOptedIn: 3 });
    const res = await count('VIP Bridal');
    expect(res.status).toBe(200);
    expect(res.body.selected).toEqual({ audience: 'VIP Bridal', reachable: 86, skipped: 4 });
    expect(numbers(res.body, 'High net worth')).toEqual({ audience: 'High net worth', reachable: 142, skipped: 3 });
    expect((res.body.audiences as Array<{ audience: string }>).map((a) => a.audience)).toEqual([
      'All',
      'VIP Bridal',
      'High net worth',
      'Regular',
      'Wholesale',
    ]);
  });
  it('AC2: All counts every active customer of every group once', async () => {
    await addGroup(h, 'Regular', { optedIn: 10, notOptedIn: 5 });
    await addGroup(h, 'Wholesale', { optedIn: 0, notOptedIn: 2 });
    const res = await count('All');
    expect(res.body.selected).toEqual({ audience: 'All', reachable: 86 + 142 + 10, skipped: 4 + 3 + 5 + 2 });
    expect(numbers(res.body, 'Wholesale')).toMatchObject({ reachable: 0, skipped: 2 });
  });
  it('AC3: an erased customer is neither reachable nor skipped, even with a stale opted-in flag', async () => {
    const before = (await count('VIP Bridal')).body.selected;
    const gone = await addNamed(h, 'Erased Person', 'VIP Bridal', true);
    await h.pool.query(`update customers set status = 'erased' where id = $1`, [gone.id]);
    await addGroup(h, 'VIP Bridal', { optedIn: 3, notOptedIn: 3 }, 'erased');
    expect((await count('VIP Bridal')).body.selected).toEqual(before);
    const all = (await count('All')).body.selected as { reachable: number; skipped: number };
    const resolved = await resolveAudience(h.pool, h.shop, 'All');
    expect(resolved.reachable).toHaveLength(all.reachable);
    expect(resolved.skipped).toBe(all.skipped);
  });
  it('AC4: Meera opting out a minute ago takes one from reachable and gives one to skipped', async () => {
    const meera = await addNamed(h, 'Meera', 'VIP Bridal', true, 'CU-701');
    const before = (await count('VIP Bridal')).body.selected as { reachable: number; skipped: number };
    const out = await h.asStaff('recordConsent', { customerId: meera.code, kind: 'opt_out', source: 'counter' });
    expect(out.status).toBe(200);
    const after = (await count('VIP Bridal')).body.selected as { reachable: number; skipped: number };
    expect(after).toMatchObject({ reachable: before.reachable - 1, skipped: before.skipped + 1 });
  });
  it('answers numbers only: no name, phone or code', async () => {
    const res = await count('VIP Bridal');
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/Meera|Customer \d|\+91|CU-\d/);
    expect(Object.keys(res.body).sort()).toEqual(['audiences', 'ok', 'selected']);
  });
  it('an audience outside the stored groups is a validation refusal, and no audience asked gives selected null', async () => {
    const bad = await count('Collectors');
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ code: 'validation', field: 'audience' });
    expect((await count()).body.selected).toBeNull();
  });
  it('AC5: 5,000 customers are counted in under 2 seconds', async () => {
    await addGroup(h, 'Regular', { optedIn: 3500, notOptedIn: 1500 });
    const started = performance.now();
    const res = await count('All');
    const took = performance.now() - started;
    expect(res.status).toBe(200);
    expect((res.body.selected as { reachable: number }).reachable).toBeGreaterThan(3500);
    expect(took).toBeLessThan(2000);
  }, 30_000);
  it('a karigar is refused', async () => {
    const res = await h.call('countAudience', {}, { session: h.karigar });
    expect(res).toEqual({ status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } });
  });
});
