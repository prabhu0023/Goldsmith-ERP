/**
 * EP-40-S6 AC5: a user the owner has deactivated is refused on every operation. The staff user's
 * session is created while the account is active, the owner deactivates it, and then every
 * operation of the contract is called with that same session over the production app. Each answer
 * is "unauthenticated" with the sign-in sentence, before any permission or validation answer.
 */
import { contract } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, newSession, newUser, startHarness } from '../support/api-harness.js';
const OPERATIONS = Object.keys(contract);
describeDb('a deactivated user is refused on every operation (EP-40-S6 AC5)', () => {
  let h: Harness;
  let deactivated: string;
  beforeAll(async () => {
    h = await startHarness({ production: true });
    const owner = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Sanjay Seth', role: 'owner' }));
    const staffId = await newUser(h.pool, h.shop, { name: 'Rajesh Verma', role: 'staff' });
    deactivated = await newSession(h.pool, h.shop, staffId);
    // The session works while the account is active: it is not an operation-level refusal in disguise.
    expect((await h.call('listUsers', {}, { session: deactivated })).status).toBe(403);
    const { rows } = await h.pool.query<{ version: number }>('select version from users where id = $1', [staffId]);
    expect(await h.call('deactivateUser', { userId: staffId, version: rows[0].version }, { session: owner })).toEqual({ status: 200, body: { ok: true } });
  });
  afterAll(async () => {
    await h?.close();
  });
  it.each(OPERATIONS)('%s with the deactivated user\'s session answers unauthenticated', async (op) => {
    expect(await h.call(op, {}, { session: deactivated })).toEqual({
      status: 401,
      body: { code: 'unauthenticated', message: 'Sign in to continue.' },
    });
  });
});
