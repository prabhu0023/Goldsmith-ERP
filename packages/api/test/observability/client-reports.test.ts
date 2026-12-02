/**
 * Client error reports (EP-37-S3 client half): createClientErrorReport writes one error_report line
 * with the service and role from the session (web for staff and owner, portal for a karigar) and
 * the server's release; whatever the browser says about role or release is ignored.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DEFAULT_RELEASE_VERSION } from '../../src/config.js';
import { describeDb } from '../db/db-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { captureLogger, type LogCapture } from './log-capture.js';
describeDb('EP-37-S3 client error reports', () => {
  let h: UsersHarness;
  let capture: LogCapture;
  let karigar: string;
  let karigarId: string;
  beforeAll(async () => {
    capture = captureLogger();
    h = await startUsersHarness({ logger: capture.logger });
    karigarId = await newUser(h.pool, h.shop, { name: 'Lakshmi Devi', role: 'karigar', phone: '+91 98410 44444' });
    karigar = await newSession(h.pool, h.shop, karigarId);
  });
  afterAll(async () => {
    await h?.close();
  });
  const reports = (route: string) => capture.waitFor((l) => l.kind === 'error_report' && l.routeId === route);
  it('S3 AC2: staff on stock-out reports service web, role staff and the server release, with no name or phone', async () => {
    const res = await h.call(
      'createClientErrorReport',
      {
        routeId: 'stock-out',
        source: 'error',
        message: "TypeError: Cannot read properties of undefined (reading 'tagNo')",
        stack: 'TypeError: Cannot read properties of undefined\n    at StockOut (http://localhost:3005/src/components/StockOut.tsx:42:7)',
      },
      { session: h.session },
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    const lines = await reports('stock-out');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      kind: 'error_report',
      service: 'web',
      operation: 'createClientErrorReport',
      role: 'staff',
      actorId: h.userId,
      release: DEFAULT_RELEASE_VERSION,
      source: 'error',
      outcome: 'error',
    });
    expect(String(lines[0].message)).toContain('Cannot read properties of undefined');
    expect(String(lines[0].stack)).toContain('StockOut');
    expect(typeof lines[0].requestId).toBe('string');
    expect(JSON.stringify(lines[0])).not.toMatch(/Rajesh|Verma|\+91/);
  });
  it('S3 AC3: a karigar on k-jobs reports service portal', async () => {
    const res = await h.call('createClientErrorReport', { routeId: 'k-jobs', source: 'unhandledrejection', message: 'Load failed' }, { session: karigar });
    expect(res.status).toBe(200);
    const [line] = await reports('k-jobs');
    expect(line).toMatchObject({ service: 'portal', role: 'karigar', actorId: karigarId, source: 'unhandledrejection' });
    expect(JSON.stringify(line)).not.toMatch(/Lakshmi|98410/);
  });
  it('S3 AC5: no session is refused unauthenticated and writes no report', async () => {
    const res = await h.call('createClientErrorReport', { routeId: 'today', source: 'error', message: 'Boom' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('unauthenticated');
    expect(capture.lines().filter((l) => l.kind === 'error_report' && l.routeId === 'today')).toEqual([]);
  });
  it('ignores a role, service or release the browser sends, and redacts a phone or email in the message', async () => {
    const res = await h.call(
      'createClientErrorReport',
      {
        routeId: 'customers',
        source: 'error',
        message: 'Save failed for +91 98410 55555 priya.sharma@example.com',
        role: 'owner',
        service: 'api',
        release: 'forged-1.0',
      },
      { session: h.session },
    );
    expect(res.status).toBe(200);
    const [line] = await reports('customers');
    expect(line).toMatchObject({ service: 'web', role: 'staff', release: DEFAULT_RELEASE_VERSION });
    expect(JSON.stringify(line)).not.toMatch(/forged|98410 55555|priya\.sharma/);
  });
  it('an unknown route id or an empty message is a validation refusal', async () => {
    for (const body of [
      { routeId: 'not-a-screen', source: 'error', message: 'Boom' },
      { routeId: 'today', source: 'error', message: '' },
      { routeId: 'today', source: 'console', message: 'Boom' },
    ]) {
      const res = await h.call('createClientErrorReport', body, { session: h.session });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.code).toBe('validation');
    }
  });
});
