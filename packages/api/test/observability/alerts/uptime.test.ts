/**
 * The uptime check (EP-37-S4) against a local HTTP stub of Read Health. Each check is a separate
 * call reading its state from the folder, as each `npm run uptime:check` is a separate process.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool } from '../../../src/db/connection.js';
import { readUptimeState, runUptimeCheck, UPTIME_LOG } from '../../../src/observability/uptime-check.js';
import { describeDb, newShop, type TestShop, testPool } from '../../db/db-test-helpers.js';
import { manualClock } from '../../jobs/job-test-helpers.js';
import { alertsOf, testRoute } from './alert-test-helpers.js';

type Mode = 'ok' | 'db_down' | 'error';

describeDb('EP-37-S4 uptime check', () => {
  let pool: pg.Pool;
  let server: Server;
  let target: string;
  let mode: Mode = 'ok';
  const dirs: string[] = [];
  beforeAll(async () => {
    pool = testPool(4);
    server = createServer((_req, res) => {
      const status = mode === 'ok' ? 200 : mode === 'db_down' ? 503 : 500;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(mode === 'error' ? { code: 'internal' } : { status: mode === 'ok' ? 'ok' : 'error', database: mode === 'ok' ? 'up' : 'down' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    target = `http://127.0.0.1:${(server.address() as AddressInfo).port}/health`;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  async function setup(routePool: pg.Pool = pool) {
    const dir = mkdtempSync(join(tmpdir(), 'ep37-uptime-'));
    dirs.push(dir);
    const shop: TestShop = await newShop(pool, 'Uptime shop');
    const clock = manualClock('2026-11-21T06:00:00.000Z');
    const t = testRoute(routePool, clock);
    const check = async (checkTarget = target) => {
      const result = await runUptimeCheck({
        target: checkTarget,
        timeoutMs: 2000,
        failuresBeforeAlert: 3,
        dir,
        route: t.route,
        shopId: shop.shopId,
        now: () => clock.now(),
      });
      clock.advance(60_000);
      return result;
    };
    const logLines = () =>
      readFileSync(join(dir, UPTIME_LOG), 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as Record<string, unknown>);
    return { dir, shop, clock, check, logLines, ...t };
  }

  it('AC1: a check stores its time, target, status and response time', async () => {
    mode = 'ok';
    const { check, logLines, mails } = await setup();
    const r = await check();
    expect(r).toMatchObject({ ok: true, status: 200, reason: null, alerted: false });
    expect(logLines()).toEqual([{ at: '2026-11-21T06:00:00.000Z', target: expect.stringMatching(/^127\.0\.0\.1:\d+\/health$/), status: 200, responseMs: expect.any(Number), ok: true }]);
    expect(mails.sent).toEqual([]);
  });

  it('AC2, AC3, AC4: three failures in a row (database down counts) give one alert with the first failure time; recovery resolves it', async () => {
    const { dir, shop, check, logLines, mails } = await setup();
    mode = 'db_down';
    expect((await check()).reason).toBe('database_down');
    mode = 'error';
    expect((await check()).alerted).toBe(false);
    expect(await alertsOf(pool, shop)).toEqual([]);
    const third = await check();
    expect(third).toMatchObject({ ok: false, reason: 'http_500', consecutiveFailures: 3, alerted: true });
    // More failures in the same outage: still one alert.
    await check();
    await check();
    const alerts = await alertsOf(pool, shop);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: 'uptime_down', severity: 'high', status: 'open', count: 1, first_at: new Date('2026-11-21T06:00:00.000Z') });
    expect(alerts[0].message).toContain('first failure at 2026-11-21T06:00:00.000Z UTC (2026-11-21 11:30 Asia/Kolkata)');
    expect(alerts[0].ref).toMatch(/^127\.0\.0\.1:\d+\/health$/);
    expect(mails.sent).toHaveLength(1);
    expect(mails.sent[0].subject).toMatch(/^\[JGD alert\] high uptime_down 127\.0\.0\.1:\d+\/health is down$/);
    mode = 'ok';
    expect((await check()).recovered).toBe(true);
    const after = await alertsOf(pool, shop);
    expect(after[0]).toMatchObject({ status: 'resolved', resolved_at: new Date('2026-11-21T06:05:00.000Z') });
    expect(mails.sent).toHaveLength(2);
    expect(mails.sent[1].subject).toMatch(/^\[JGD alert\] resolved .* is back up$/);
    expect(readUptimeState(dir)).toEqual({ consecutiveFailures: 0, firstFailureAt: null, alertOpen: false, alertCode: null });
    expect(logLines().map((l) => l.ok)).toEqual([false, false, false, false, false, true]);
  });

  it('AC5: with the target and the database unreachable, the alert is still emailed after three failures', async () => {
    const deadPool = createPool('postgres://postgres:postgres@127.0.0.1:1/none', 1, { connectTimeoutMs: 1000, queryTimeoutMs: 1000 });
    deadPool.on('error', () => {});
    try {
      const { dir, check, mails } = await setup(deadPool);
      const unreachable = 'http://127.0.0.1:1/health';
      await check(unreachable);
      await check(unreachable);
      const r = await check(unreachable);
      expect(r).toMatchObject({ ok: false, status: null, reason: 'unreachable', alerted: true });
      expect(mails.sent).toHaveLength(1);
      expect(mails.sent[0].subject).toBe('[JGD alert] high uptime_down 127.0.0.1:1/health is down');
      expect(mails.sent[0].text).toContain('not recorded (the database could not be reached)');
      expect(readUptimeState(dir)).toMatchObject({ alertOpen: true, alertCode: null, consecutiveFailures: 3 });
    } finally {
      await deadPool.end();
    }
  }, 30000);
});
