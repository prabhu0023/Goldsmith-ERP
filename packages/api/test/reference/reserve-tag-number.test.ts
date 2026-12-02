/** Reserve Next tag number (EP-15-S6): TAG-MMYY-NNNN from one atomic shop counter (Q2). */
import { shopDateTime } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { reserveTagNumber } from '../../src/reference/reserve-tag-number.js';
import { addPiece, describeDb, newShop } from '../db/db-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { releaseTogether } from '../support/concurrency.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { runDirect } from './direct.js';
describeDb('reserveTagNumber (EP-15-S6)', () => {
  let h: UsersHarness;
  let karigar: string;
  beforeAll(async () => {
    h = await startUsersHarness({ poolSize: 20 });
    karigar = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Vijay Kumar', role: 'karigar' }));
    for (const tag of ['TAG-6120', 'TAG-8841', 'TAG-9107']) await addPiece(h.pool, h.shop, tag);
  });
  afterAll(async () => {
    await h?.close();
  });
  const reserve = (session = h.session) => h.call('reserveTagNumber', {}, { session });
  const counter = async (shopId = h.shop.shopId) =>
    (await h.pool.query<{ last_number: number }>('select last_number from tag_format where shop_id = $1', [shopId])).rows[0]
      ?.last_number;
  it('AC1, AC5: the first number is one above the highest in use, in the decided format with the shop month', async () => {
    expect(await counter()).toBeUndefined();
    expect(await reserve()).toEqual({ status: 200, body: { ok: true, tagNo: 'TAG-1126-9108' } });
    expect(await counter()).toBe(9108);
  });
  it('AC4: a number handed out and never saved is not handed out again; the owner may reserve too', async () => {
    expect((await reserve(h.owner)).body.tagNo).toBe('TAG-1126-9109');
    expect((await reserve()).body.tagNo).toBe('TAG-1126-9110');
  });
  it('AC2, AC3: 50 reserves at the same moment get 50 distinct numbers and move the counter by exactly 50', async () => {
    const before = await counter();
    const answers = await releaseTogether(Array.from({ length: 50 }, () => () => reserve()));
    expect(answers.every((a) => a.status === 200)).toBe(true);
    const tags = answers.map((a) => a.body.tagNo as string);
    expect(new Set(tags).size).toBe(50);
    expect(await counter()).toBe((before ?? 0) + 50);
  });
  it('writes no audit entry: no shop record changes until a tag is saved', async () => {
    const { rows } = await h.pool.query('select count(*)::int as n from audit_entries where shop_id = $1', [h.shop.shopId]);
    expect(rows[0].n).toBe(0);
  });
  it('AC6: a karigar is refused with forbidden', async () => {
    const before = await counter();
    expect(await reserve(karigar)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
    expect(await counter()).toBe(before);
  });
  it('AC5: starts above a TAG-MMYY-NNNN number already in use, ignoring tags of another form', async () => {
    const shop = await newShop(h.pool, 'Second shop');
    await addPiece(h.pool, shop, 'TAG-9404');
    await addPiece(h.pool, shop, 'TAG-1126-9500');
    await addPiece(h.pool, shop, 'TAG-OTHER-99999');
    const at = shopDateTime('2026-11-28', 11, 0);
    const tag = await runDirect(h.pool, shop, new Date(at), (tx, ctx) => reserveTagNumber(tx, ctx, {}));
    expect(tag).toEqual({ ok: true, tagNo: 'TAG-1126-9501' });
  });
  it('Q2: one counter keeps going across months: TAG-1126-9405 is followed by TAG-1226-9406', async () => {
    const shop = await newShop(h.pool, 'Third shop');
    await addPiece(h.pool, shop, 'TAG-9404');
    const run = (date: string) => runDirect(h.pool, shop, new Date(shopDateTime(date, 11, 0)), (tx, ctx) => reserveTagNumber(tx, ctx, {}));
    expect((await run('2026-11-30')).tagNo).toBe('TAG-1126-9405');
    expect((await run('2026-12-01')).tagNo).toBe('TAG-1226-9406');
  });
});
