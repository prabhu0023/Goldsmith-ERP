import { afterAll, beforeAll, expect, it } from 'vitest';
import { issueActivationLink } from '../../src/auth/activation.js';
import { passwordHasher } from '../../src/auth/password-hash.js';
import { hashSecret } from '../../src/auth/session-store.js';
import { runInTransaction } from '../../src/pipeline/operation-transaction.js';
import { describeDb } from '../db/db-test-helpers.js';
import { newUser } from '../support/api-harness.js';
import { mutableClock } from '../support/test-clock.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
const T0 = new Date('2026-11-21T10:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const FIRST_PASSWORD = 'counter-2026';
const NEW_PASSWORD = 'showroom-2026';
const MEENA = { name: 'Meena Pillai', phone: '+91 98412 39001', email: 'meena.pillai@example.com' };
/**
 * EP-39-S2 AC6, local part: the D4 password and link rules hold in the code as built. Activation,
 * reset and sign-in run with the production password hasher.
 */
describeDb('D4 password and link review (EP-39-S2 AC6)', () => {
  const clock = mutableClock(T0);
  let h: UsersHarness;
  let meena: string;
  /** Every token the flows handed out; none may be stored or logged. */
  const tokens: string[] = [];
  let n = 0;
  beforeAll(async () => {
    h = await startUsersHarness({ clock, auth: { passwords: passwordHasher } });
    meena = await newUser(h.pool, h.shop, { ...MEENA, status: 'pending_activation' });
  });
  afterAll(async () => {
    await h.close();
  });
  const lastToken = (): string => {
    const token = (h.mailer.messages().at(-1)?.link ?? '').split('#token=')[1] ?? '';
    expect(token).not.toBe('');
    tokens.push(token);
    return token;
  };
  const issueActivation = async (userId: string): Promise<string> => {
    await runInTransaction(
      h.pool,
      (tx) =>
        issueActivationLink(tx, {
          shopId: h.shop.shopId,
          userId,
          actor: { kind: 'system' },
          at: clock.now(),
          mailer: h.mailer,
          appUrl: 'http://localhost:3000',
        }),
      () => {},
    );
    return lastToken();
  };
  const requestReset = async (phone: string): Promise<string> => {
    expect((await h.auth('requestPasswordReset', { phone })).status).toBe(200);
    return lastToken();
  };
  const linkState = async (token: string, purpose: 'activation' | 'reset') =>
    (await h.auth('checkPasswordLink', { token, purpose })).body;
  const hashOf = async (userId: string) =>
    (await h.pool.query<{ password_hash: string | null }>('select password_hash from users where id = $1', [userId]))
      .rows[0].password_hash;
  const pendingUser = async () => {
    n += 1;
    return newUser(h.pool, h.shop, {
      name: `Pending ${n}`,
      phone: `+91 98412 4${String(n).padStart(4, '0')}`,
      email: `pending.${n}@example.com`,
      status: 'pending_activation',
    });
  };
  it('activation and reset store an scrypt hash with the D4 parameters, and sign-in works with it', async () => {
    clock.set(T0);
    const activation = await issueActivation(meena);
    expect((await h.auth('activateAccount', { token: activation, password: FIRST_PASSWORD })).status).toBe(200);
    expect(await hashOf(meena)).toMatch(/^\$scrypt\$ln=15,r=8,p=3\$/);
    expect((await h.auth('signIn', { phone: MEENA.phone, password: FIRST_PASSWORD })).status).toBe(200);
    const reset = await requestReset(MEENA.phone);
    expect((await h.auth('resetPassword', { token: reset, password: NEW_PASSWORD })).status).toBe(200);
    const hash = await hashOf(meena);
    expect(hash).toMatch(/^\$scrypt\$ln=15,r=8,p=3\$/);
    expect(hash).not.toContain(NEW_PASSWORD);
    expect((await h.auth('signIn', { phone: MEENA.phone, password: NEW_PASSWORD })).status).toBe(200);
    expect((await h.auth('signIn', { phone: MEENA.phone, password: FIRST_PASSWORD })).status).toBe(401);
  });
  it('password_links holds only the sha256 hex of each token, never the token or the link', async () => {
    const { rows } = await h.pool.query<{ token_hash: string; row: string }>(
      'select token_hash, row_to_json(l)::text as row from password_links l where shop_id = $1',
      [h.shop.shopId],
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const { token_hash } of rows) expect(token_hash).toMatch(/^[0-9a-f]{64}$/);
    const hashes = rows.map((r) => r.token_hash);
    for (const token of tokens) {
      expect(hashes).toContain(hashSecret(token));
      for (const { row } of rows) {
        expect(row).not.toContain(token);
        expect(row).not.toContain('#token=');
      }
    }
  });
  it('a used activation link and one older than 24 h are refused and change nothing', async () => {
    clock.set(new Date(T0.getTime() + 10 * HOUR));
    const used = await pendingUser();
    const usedToken = await issueActivation(used);
    expect((await h.auth('activateAccount', { token: usedToken, password: FIRST_PASSWORD })).status).toBe(200);
    const afterUse = await hashOf(used);
    expect(await linkState(usedToken, 'activation')).toEqual({ ok: true, state: 'used' });
    const again = await h.auth('activateAccount', { token: usedToken, password: NEW_PASSWORD });
    expect({ status: again.status, body: again.body }).toEqual({
      status: 422,
      body: { code: 'rule_refused', message: 'This link has already been used.' },
    });
    expect(await hashOf(used)).toBe(afterUse);
    const late = await pendingUser();
    const lateToken = await issueActivation(late);
    clock.advance(24 * HOUR + MINUTE);
    expect(await linkState(lateToken, 'activation')).toEqual({ ok: true, state: 'expired' });
    const expired = await h.auth('activateAccount', { token: lateToken, password: FIRST_PASSWORD });
    expect({ status: expired.status, body: expired.body }).toEqual({
      status: 422,
      body: { code: 'rule_refused', message: 'This link has expired. Ask the shop owner to send a new one.' },
    });
    expect(await hashOf(late)).toBeNull();
  });
  it('a used reset link and one older than 1 h are refused and change nothing', async () => {
    clock.set(new Date(T0.getTime() + 40 * HOUR));
    const late = await requestReset(MEENA.phone);
    const before = await hashOf(meena);
    clock.advance(61 * MINUTE);
    expect(await linkState(late, 'reset')).toEqual({ ok: true, state: 'expired' });
    const expired = await h.auth('resetPassword', { token: late, password: FIRST_PASSWORD });
    expect({ status: expired.status, body: expired.body }).toEqual({
      status: 422,
      body: { code: 'rule_refused', message: 'This link has expired. Ask for a new one.' },
    });
    expect(await hashOf(meena)).toBe(before);
    const used = await requestReset(MEENA.phone);
    expect((await h.auth('resetPassword', { token: used, password: FIRST_PASSWORD })).status).toBe(200);
    const afterUse = await hashOf(meena);
    const again = await h.auth('resetPassword', { token: used, password: NEW_PASSWORD });
    expect(again.status).toBe(422);
    expect(again.body).toMatchObject({ code: 'rule_refused' });
    expect(await hashOf(meena)).toBe(afterUse);
  });
  it('forgot-password answers a known and an unknown phone with the same status, headers and body', async () => {
    const raw = async (phone: string) => {
      const res = await fetch(`${h.base}/api/auth/requestPasswordReset`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      return `${res.status} ${res.headers.get('content-type')} ${res.headers.get('set-cookie')} ${await res.text()}`;
    };
    expect(await raw(MEENA.phone)).toBe(await raw('+91 90000 39039'));
  });
  it('nothing the app logged holds a password or a link token', () => {
    const text = h.logged
      .map(({ message, err }) => `${message} ${err instanceof Error ? `${err.message} ${err.stack ?? ''}` : JSON.stringify(err)}`)
      .join('\n');
    for (const secret of [FIRST_PASSWORD, NEW_PASSWORD, ...tokens]) expect(text).not.toContain(secret);
  });
});
