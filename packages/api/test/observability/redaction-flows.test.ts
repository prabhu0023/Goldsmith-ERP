/**
 * Redaction over real flows (EP-37-S2 AC1, AC5): Sanjay Seth signs in with his phone and password
 * (a wrong one first), Meena Iyer resets her password from the emailed link. Every structured
 * line and error report the api wrote for those requests is searched for the passwords, the link,
 * its token, the phones and the email address: none appears. The ids are still there.
 *
 * AC2 (an edit token agreed and applied) waits on EP-25's Propose edit (FU-EP37-05).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createErrorReporter } from '../../src/observability/error-reporter.js';
import { describeDb } from '../db/db-test-helpers.js';
import { newUserWithPassword } from '../support/api-harness.js';
import { PASSWORD, signIn, startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { captureLogger, type LogCapture } from './log-capture.js';

const MEENA = { name: 'Meena Iyer', phone: '+91 98410 66666', email: 'meena.iyer@example.com' };
const WRONG_PASSWORD = 'not-the-password-71';
const RESET_PASSWORD = 'Meena-resets-2027';

describeDb('no secret or personal data in any log line (EP-37-S2)', () => {
  let h: UsersHarness;
  let capture: LogCapture;
  let resetLink = '';
  let resetToken = '';
  beforeAll(async () => {
    capture = captureLogger();
    h = await startUsersHarness({ logger: capture.logger, log: createErrorReporter({ logger: capture.logger, release: 'test' }) });
    await newUserWithPassword(h.pool, h.shop, { ...MEENA, role: 'staff', password: 'Meena-old-2026' });
    expect((await signIn(h, '+91 98410 33333', WRONG_PASSWORD)).status).toBe(401);
    expect((await signIn(h, '+91 98410 33333')).status).toBe(200);
    expect((await h.auth('requestPasswordReset', { phone: MEENA.phone })).status).toBe(200);
    resetLink = h.mailer.messages().filter((m) => m.to === MEENA.email).at(-1)?.link ?? '';
    resetToken = resetLink.split('#token=')[1] ?? '';
    expect(resetToken).not.toBe('');
    expect((await h.auth('resetPassword', { token: resetToken, password: RESET_PASSWORD })).status).toBe(200);
    await capture.waitFor((l) => l.operation === 'resetPassword');
  }, 60_000);
  afterAll(async () => {
    await h?.close();
  });

  it('AC1 and AC5: no password, link, token, phone or email address appears in any line', () => {
    const text = capture.raw.join('\n');
    expect(capture.lines().map((l) => l.operation)).toEqual(
      expect.arrayContaining(['signIn', 'requestPasswordReset', 'resetPassword']),
    );
    for (const secret of [PASSWORD, WRONG_PASSWORD, RESET_PASSWORD, resetLink, resetToken, '98410', MEENA.email, 'sanjay.seth@example.com']) {
      expect(text.includes(secret), `a line holds ${secret.slice(0, 4)}…`).toBe(false);
    }
  });

  it('logs the sign-ins as refused then ok, naming no person', () => {
    const signedIn = capture.lines().filter((l) => l.operation === 'signIn');
    expect(signedIn.map((l) => l.outcome)).toEqual(['refused', 'ok']);
    expect(signedIn[0].code).toBe('unauthenticated');
    expect(capture.raw.join('\n')).not.toMatch(/Meena|Sanjay/);
  });
});
