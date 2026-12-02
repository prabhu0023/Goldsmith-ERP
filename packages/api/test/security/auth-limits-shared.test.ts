import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { HIGH_AUTH_LIMITS, type Harness, newUserWithPassword, startHarness } from '../support/api-harness.js';
const PASSWORD = 'gold2026!';
const PHONE = '+91 98411 39039';
const LIMITS = { ...HIGH_AUTH_LIMITS, signInPerPhone: 2 };
/** EP-39-S2 AC5: the sign-in limit is counted in the database, so it holds across api instances. */
describeDb('sign-in limit shared by two api instances (EP-39-S2 AC5)', () => {
  let a: Harness;
  let b: Harness;
  beforeAll(async () => {
    a = await startHarness({ auth: { limits: LIMITS } });
    const shopId = a.shop.shopId;
    // A second app on the same database, serving the same installation shop.
    b = await startHarness({ auth: { limits: LIMITS, installationShop: async () => shopId } });
    await newUserWithPassword(a.pool, a.shop, { name: 'Kavya Menon', phone: PHONE, password: PASSWORD });
  });
  afterAll(async () => {
    await a.close();
    await b.close();
  });
  it('sign-in for one phone alternating between two instances is refused on the third attempt', async () => {
    const first = await a.auth('signIn', { phone: PHONE, password: PASSWORD });
    const second = await b.auth('signIn', { phone: PHONE, password: PASSWORD });
    expect([first.status, second.status]).toEqual([200, 200]);
    const third = await a.auth('signIn', { phone: PHONE, password: PASSWORD });
    expect({ status: third.status, body: third.body }).toEqual({
      status: 429,
      body: { code: 'rate_limited', message: 'Too many requests. Wait a few minutes and try again.' },
    });
    expect(third.setCookie).toBeNull();
    const { rows } = await a.pool.query<{ hits: number }>(
      "select hits from rate_limit_counters where shop_id = $1 and bucket like 'sign_in:phone:%'",
      [a.shop.shopId],
    );
    expect(rows.map((r) => r.hits)).toEqual([3]);
  });
});
