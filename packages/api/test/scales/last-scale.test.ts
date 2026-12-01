/** readMyLastScale and setMyLastScale: the last scale remembered for the session (EP-14-S9). */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newSession, newUser, SERVER_NOW } from '../support/api-harness.js';
import { FORBIDDEN_KARIGAR, type ScaleHarness, startScaleHarness, validation } from './scale-test-helpers.js';

describeDb('last scale for the session (EP-14-S9)', () => {
  let h: ScaleHarness;
  beforeAll(async () => {
    h = await startScaleHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(async () => {
    await h.pool.query('delete from user_scale_preference where shop_id = $1', [h.shop.shopId]);
    await h.pool.query(`update scales set status = 'active', retired_at = null where shop_id = $1 and code <> 'SC-OLD'`, [
      h.shop.shopId,
    ]);
  });

  const set = (scaleId: string, session = h.session) => h.call('setMyLastScale', { scaleId }, { session });
  const read = async (session = h.session) => (await h.call('readMyLastScale', {}, { session })).body.scaleId;
  const preferences = async () =>
    (await h.pool.query('select count(*)::int as n from user_scale_preference where shop_id = $1', [h.shop.shopId])).rows[0].n;

  it('reads null before any scale is picked', async () => {
    expect(await read()).toBeNull();
  });

  it('AC1: the scale picked last is the default for the next weighing', async () => {
    expect(await set('SC-PLAT')).toEqual({ status: 200, body: { ok: true } });
    expect(await read()).toBe('SC-PLAT');
    await set('SC-BENCH');
    expect(await read()).toBe('SC-BENCH');
  });

  it('AC2: the same user on another device sees it while the session that picked it is live', async () => {
    const second = await newSession(h.pool, h.shop, h.userId);
    await set('SC-PLAT');
    expect(await read(second)).toBe('SC-PLAT');
  });

  it('AC3: after sign-out the default is gone', async () => {
    const first = await newSession(h.pool, h.shop, h.userId);
    const second = await newSession(h.pool, h.shop, h.userId);
    await set('SC-PLAT', first);
    expect((await h.auth('signOut', {}, { token: first })).status).toBe(200);
    expect(await read(second)).toBeNull();
  });

  it('AC3: after the session that picked it expires the default is gone', async () => {
    const first = await newSession(h.pool, h.shop, h.userId);
    await set('SC-PLAT', first);
    await h.pool.query(
      `update sessions set expires_at = $2
        where id = (select session_id from user_scale_preference where user_id = $1)`,
      [h.userId, new Date(SERVER_NOW.getTime() - 60_000)],
    );
    expect(await read()).toBeNull();
  });

  it('AC4: a remembered scale that is retired is no longer the default', async () => {
    await set('SC-PLAT');
    await h.pool.query(`update scales set status = 'retired', retired_at = $2 where shop_id = $1 and code = 'SC-PLAT'`, [
      h.shop.shopId,
      SERVER_NOW,
    ]);
    expect(await read()).toBeNull();
  });

  it('AC5: an unknown or retired scale is refused with the sentence and nothing is written', async () => {
    expect(await set('SC-NOPE')).toEqual(validation('scaleId'));
    expect(await set('SC-OLD')).toEqual(validation('scaleId'));
    expect(await preferences()).toBe(0);
  });

  it("one staff member's choice does not change another's", async () => {
    const otherId = await newUser(h.pool, h.shop, { name: 'Priya Nair', role: 'staff' });
    const other = await newSession(h.pool, h.shop, otherId);
    await set('SC-PLAT');
    expect(await read(other)).toBeNull();
    await set('SC-BENCH', other);
    expect(await read()).toBe('SC-PLAT');
    expect(await read(other)).toBe('SC-BENCH');
  });

  it('a karigar session answers 403 for both', async () => {
    expect(await set('SC-PLAT', h.karigarSession)).toEqual(FORBIDDEN_KARIGAR);
    expect(await h.call('readMyLastScale', {}, { session: h.karigarSession })).toEqual(FORBIDDEN_KARIGAR);
  });

  it('writes no audit entry (a preference, not a shop record)', async () => {
    const count = async () =>
      (await h.pool.query('select count(*)::int as n from audit_entries where shop_id = $1', [h.shop.shopId])).rows[0].n;
    const before = await count();
    await set('SC-PLAT');
    expect(await count()).toBe(before);
  });

  describe('input', () => {
    it('refuses a blank scaleId', async () => {
      expect((await h.call('setMyLastScale', { scaleId: '  ' }, { session: h.session })).body).toMatchObject({
        code: 'validation',
        field: 'scaleId',
      });
    });
  });
});
