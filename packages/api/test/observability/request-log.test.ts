/**
 * One API log line per request (EP-37-S1 AC1, AC3, AC4) and API error reports (EP-37-S3 AC1, AC4).
 * The production wiring serves markLeadLost; the fixture operations give a rule refusal
 * (stockOutPiece of a sold piece) and an unhandled exception (writeThenCrash).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createErrorReporter } from '../../src/observability/error-reporter.js';
import { addPiece, describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { captureLogger, type LogCapture } from './log-capture.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describeDb('API request log lines (EP-37-S1)', () => {
  describe('production wiring', () => {
    let h: UsersHarness;
    let capture: LogCapture;
    beforeAll(async () => {
      capture = captureLogger();
      h = await startUsersHarness({ logger: capture.logger });
      await h.pool.query(
        `insert into leads (shop_id, code, source, state, arrived_at, customer_name, phone)
         values ($1, 'LD-2026-713', 'whatsapp', 'opened', now(), 'Priya Sharma', '+91 90000 00001')`,
        [h.shop.shopId],
      );
    });
    afterAll(async () => {
      await h?.close();
    });

    it('AC1: markLeadLost as Rajesh Verma (staff) writes exactly one api line with every field', async () => {
      const res = await fetch(`${h.base}/api/ops/markLeadLost`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `gs_session=${h.session}`, 'x-request-id': 'from-the-browser' },
        body: JSON.stringify({ leadId: 'LD-2026-713', reason: 'Customer went elsewhere.' }),
      });
      expect(res.status).toBe(200);
      const requestId = res.headers.get('x-request-id') ?? '';
      // The browser's header is ignored: the api makes its own id.
      expect(requestId).toMatch(UUID);
      const lines = await capture.waitFor((l) => l.requestId === requestId && l.service === 'api');
      expect(lines).toHaveLength(1);
      const line = lines[0];
      expect(line).toMatchObject({
        requestId,
        service: 'api',
        operation: 'markLeadLost',
        actorId: h.userId,
        role: 'staff',
        outcome: 'ok',
      });
      expect(new Date(String(line.time)).toISOString()).toBe(line.time);
      expect(String(line.time).endsWith('Z')).toBe(true);
      expect(Number.isInteger(line.durationMs)).toBe(true);
      expect(line.durationMs as number).toBeGreaterThanOrEqual(0);
      // The lead's customer name and phone never reach the line.
      expect(JSON.stringify(line)).not.toMatch(/Priya|90000/);
    });

    it('names /health readHealth and a refused call without a session refused unauthenticated', async () => {
      const health = await fetch(`${h.base}/health`);
      const healthId = health.headers.get('x-request-id');
      expect((await capture.waitFor((l) => l.requestId === healthId))[0]).toMatchObject({ operation: 'readHealth', outcome: 'ok' });
      const anon = await h.call('markLeadLost', { leadId: 'LD-2026-713' });
      expect(anon.status).toBe(401);
      const line = (await capture.waitFor((l) => l.operation === 'markLeadLost' && l.outcome === 'refused'))[0];
      expect(line).toMatchObject({ service: 'api', outcome: 'refused', code: 'unauthenticated' });
      expect(line.actorId).toBeUndefined();
    });
  });

  describe('fixture operations', () => {
    let h: Harness;
    let capture: LogCapture;
    beforeAll(async () => {
      capture = captureLogger();
      h = await startHarness({ logger: capture.logger, log: createErrorReporter({ logger: capture.logger, release: 'test-release' }) });
      await addPiece(h.pool, h.shop, 'TAG-SOLD-1');
      await h.pool.query(`update pieces set status = 'billed' where shop_id = $1 and tag_no = 'TAG-SOLD-1'`, [h.shop.shopId]);
      await addPiece(h.pool, h.shop, 'TAG-CRASH-1');
    });
    afterAll(async () => {
      await h?.close();
    });
    const callWithId = async (op: string, body: unknown) => {
      const res = await fetch(`${h.base}/api/ops/${op}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: `gs_session=${h.session}` },
        body: JSON.stringify(body),
      });
      return { status: res.status, requestId: res.headers.get('x-request-id') ?? '' };
    };

    it('AC3 and S3 AC4: a rule refusal is logged refused with rule_refused, and no error report is made', async () => {
      const { status, requestId } = await callWithId('stockOutPiece', { pieceId: 'TAG-SOLD-1' });
      expect(status).toBe(422);
      const lines = await capture.waitFor((l) => l.requestId === requestId);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ service: 'api', operation: 'stockOutPiece', outcome: 'refused', code: 'rule_refused', role: 'staff' });
      expect(capture.lines().some((l) => l.requestId === requestId && l.kind === 'error_report')).toBe(false);
    });

    it('AC4 and S3 AC1: an unhandled exception is logged error, with one error report of the same request id, release and stack', async () => {
      const { status, requestId } = await callWithId('writeThenCrash', { pieceId: 'TAG-CRASH-1' });
      expect(status).toBe(500);
      await capture.waitFor((l) => l.requestId === requestId && l.kind === undefined);
      const lines = capture.lines().filter((l) => l.requestId === requestId);
      const reports = lines.filter((l) => l.kind === 'error_report');
      const requestLines = lines.filter((l) => l.kind === undefined);
      expect(requestLines).toHaveLength(1);
      expect(requestLines[0]).toMatchObject({ service: 'api', operation: 'writeThenCrash', outcome: 'error', code: 'internal' });
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({
        kind: 'error_report',
        service: 'api',
        release: 'test-release',
        requestId,
        operation: 'writeThenCrash',
        outcome: 'error',
        message: '[api] unexpected error: boom at /secret/path.ts',
      });
      expect(String(reports[0].stack)).toContain('boom');
    });

    it('a validation refusal is refused with code validation, not an error', async () => {
      const { status, requestId } = await callWithId('stockOutPiece', {});
      expect(status).toBe(400);
      expect((await capture.waitFor((l) => l.requestId === requestId))[0]).toMatchObject({ outcome: 'refused', code: 'validation' });
    });
  });
});
