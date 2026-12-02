/**
 * List Sellers (EP-26-S6): active staff and the owner, by name; no karigar, no deactivated or
 * not-yet-activated user; a karigar is refused.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newUser } from '../support/api-harness.js';
import { type StockOutHarness, startStockOutHarness } from './stock-out-test-helpers.js';
type Item = { userId: string; name: string; role: string };
describeDb('listSellers (EP-26-S6)', () => {
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startStockOutHarness();
    await newUser(h.pool, h.shop, { name: 'Gone Staff', role: 'staff', status: 'deactivated' });
    await newUser(h.pool, h.shop, { name: 'Not Yet', role: 'staff', status: 'pending_activation' });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S6 AC1, AC3: lists the active staff and owner by name, and nobody else', async () => {
    const res = await h.call('listSellers', {}, { session: h.session });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, nextCursor: null });
    expect(res.body.items).toEqual([
      { userId: h.deepak.id, name: 'Deepak Rao', role: 'staff' },
      { userId: h.userId, name: 'Rajesh Verma', role: 'staff' },
      { userId: h.ownerId, name: 'Sanjay Seth', role: 'owner' },
    ]);
    expect(Object.keys((res.body.items as Item[])[0]).sort()).toEqual(['name', 'role', 'userId']);
    expect((await h.asOwner('listSellers', {})).body.items).toEqual(res.body.items);
  });
  it('pages by name with a cursor and answers a bad cursor as validation', async () => {
    const first = await h.call('listSellers', { pageSize: 2 }, { session: h.session });
    expect((first.body.items as Item[]).map((i) => i.name)).toEqual(['Deepak Rao', 'Rajesh Verma']);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await h.call('listSellers', { pageSize: 2, cursor: first.body.nextCursor }, { session: h.session });
    expect((second.body.items as Item[]).map((i) => i.name)).toEqual(['Sanjay Seth']);
    expect(second.body.nextCursor).toBeNull();
    const bad = await h.call('listSellers', { cursor: 'nonsense' }, { session: h.session });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('validation');
  });
  it('refuses a karigar with forbidden', async () => {
    const res = await h.call('listSellers', {}, { session: h.karigar.session });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('forbidden');
  });
});
