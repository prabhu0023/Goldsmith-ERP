/**
 * Listing and acknowledging alerts (EP-37-S10): the store functions, the resend of unacknowledged
 * high alerts, the alerts:list / alerts:ack commands, and that no shop session can reach alerts.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool } from '../../../src/db/connection.js';
import { loadShopContext } from '../../../src/db/shop-context.js';
import { resendDueAlerts } from '../../../src/observability/alerts/alert-route.js';
import { acknowledgeAlert, type AlertInput, listAlerts, recordAlert } from '../../../src/observability/alerts/alert-store.js';
import { describeDb, newShop, type TestShop, testPool } from '../../db/db-test-helpers.js';
import { manualClock } from '../../jobs/job-test-helpers.js';
import { migratedSource, type SourceDatabase } from '../../ops/ops-test-helpers.js';
import { newSession, newUser } from '../../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../../users/user-test-helpers.js';
import { testRoute } from './alert-test-helpers.js';

const run = promisify(execFile);
const apiDir = fileURLToPath(new URL('../../../', import.meta.url));

const input = (subject: string, severity: 'high' | 'normal' = 'normal'): AlertInput => ({
  kind: 'send_failed',
  subject,
  severity,
  message: `${subject} after its last retry`,
  groupKey: `test:${subject}`,
});

describeDb('EP-37-S10 acknowledge alerts', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(6);
  });
  afterAll(async () => {
    await pool.end();
  });

  async function shopWithThreeAlerts() {
    const shop: TestShop = await newShop(pool, 'Acknowledge shop');
    const clock = manualClock('2026-11-21T06:00:00.000Z');
    const t = testRoute(pool, clock);
    const codes: string[] = [];
    for (const [subject, severity] of [
      ['wish send failed', 'normal'],
      ['edit token send failed', 'high'],
      ['lead-sla-breach failed', 'normal'],
    ] as const) {
      codes.push((await t.route.raise({ ...input(subject, severity), shopId: shop.shopId })).code as string);
      clock.advance(5 * 60_000);
    }
    return { shop, clock, codes, ...t };
  }

  it('AC1: three open alerts are listed newest first with time, kind, severity and message', async () => {
    const { shop } = await shopWithThreeAlerts();
    const alerts = await listAlerts(pool, shop);
    expect(alerts.map((a) => [a.subject, a.severity, a.kind, a.lastAt.toISOString()])).toEqual([
      ['lead-sla-breach failed', 'normal', 'send_failed', '2026-11-21T06:10:00.000Z'],
      ['edit token send failed', 'high', 'send_failed', '2026-11-21T06:05:00.000Z'],
      ['wish send failed', 'normal', 'send_failed', '2026-11-21T06:00:00.000Z'],
    ]);
    expect(alerts[0].message).toBe('lead-sla-breach failed after its last retry');
  });

  it('AC2, AC3: acknowledging records by and at and leaves the open list; a second acknowledge is refused and the first kept', async () => {
    const { shop, codes, clock } = await shopWithThreeAlerts();
    const editToken = codes[1];
    const first = await acknowledgeAlert(pool, shop, editToken, 'Asha', clock.now());
    expect(first).toMatchObject({ result: 'acknowledged', alert: { status: 'acknowledged', acknowledgedBy: 'Asha', acknowledgedAt: clock.now() } });
    expect((await listAlerts(pool, shop)).map((a) => a.code)).not.toContain(editToken);
    expect((await listAlerts(pool, shop, { all: true })).map((a) => a.code)).toContain(editToken);
    const firstAt = clock.now();
    clock.advance(60_000);
    const second = await acknowledgeAlert(pool, shop, editToken, 'Kiran', clock.now());
    expect(second).toMatchObject({ result: 'already', alert: { acknowledgedBy: 'Asha', acknowledgedAt: firstAt } });
    expect(await acknowledgeAlert(pool, shop, 'AL-2026-99999', 'Kiran', clock.now())).toEqual({ result: 'not_found' });
  });

  it('AC4: an unacknowledged high alert is sent again after 60 minutes, normal ones never, acknowledged ones not', async () => {
    const { shop, codes, clock, route, mails } = await shopWithThreeAlerts();
    expect(mails.sent).toHaveLength(3);
    // The high alert was sent at 06:05.
    clock.set('2026-11-21T07:04:00.000Z');
    expect(await resendDueAlerts(pool, route, clock.now(), 60, [shop.shopId])).toEqual([]);
    clock.set('2026-11-21T07:05:00.000Z');
    expect(await resendDueAlerts(pool, route, clock.now(), 60, [shop.shopId])).toEqual([codes[1]]);
    expect(mails.sent).toHaveLength(4);
    expect(mails.sent[3].subject).toBe('[JGD alert] high send_failed edit token send failed (reminder)');
    clock.set('2026-11-21T07:30:00.000Z');
    expect(await resendDueAlerts(pool, route, clock.now(), 60, [shop.shopId])).toEqual([]);
    await acknowledgeAlert(pool, shop, codes[1], 'Asha', clock.now());
    clock.set('2026-11-21T10:00:00.000Z');
    expect(await resendDueAlerts(pool, route, clock.now(), 60, [shop.shopId])).toEqual([]);
    expect(mails.sent).toHaveLength(4);
  });

  it('AC4: with ALERT_EMAIL unset an open high alert is not resent or retried each pass', async () => {
    const shop: TestShop = await newShop(pool, 'No alert email shop');
    const clock = manualClock('2026-11-21T06:00:00.000Z');
    const { route, mails, capture } = testRoute(pool, clock, { alertEmail: null });
    await route.raise({ ...input('edit token send failed', 'high'), shopId: shop.shopId });
    const before = capture.lines().length;
    clock.set('2026-11-21T08:00:00.000Z');
    expect(await resendDueAlerts(pool, route, clock.now(), 60, [shop.shopId])).toEqual([]);
    expect(capture.lines()).toHaveLength(before);
    expect(mails.sent).toHaveLength(0);
  });
  it('an acknowledged alert stays acknowledged: the same condition raised again inside its window is grouped, not re-sent', async () => {
    const { shop, codes, clock, route, mails } = await shopWithThreeAlerts();
    await acknowledgeAlert(pool, shop, codes[0], 'Asha', clock.now());
    clock.advance(60_000);
    const again = await route.raise({ ...input('wish send failed'), shopId: shop.shopId });
    expect(again).toMatchObject({ code: codes[0], created: false, emailed: false });
    expect(mails.sent).toHaveLength(3);
    expect((await listAlerts(pool, shop)).map((a) => a.code)).not.toContain(codes[0]);
    const all = await listAlerts(pool, shop, { all: true });
    expect(all.find((a) => a.code === codes[0])).toMatchObject({ status: 'acknowledged', acknowledgedBy: 'Asha', count: 2 });
  });
  describe('AC5: no shop session reaches alerts', () => {
    let h: UsersHarness;
    beforeAll(async () => {
      h = await startUsersHarness();
    });
    afterAll(async () => {
      await h?.close();
    });
    it('listAlerts and acknowledgeAlert answer not_found for owner, staff and karigar', async () => {
      const karigarId = await newUser(h.pool, h.shop, { name: 'Vijay Kumar', role: 'karigar' });
      const karigar = await newSession(h.pool, h.shop, karigarId);
      for (const session of [h.owner, h.session, karigar]) {
        for (const op of ['listAlerts', 'acknowledgeAlert', 'updateAlert']) {
          const res = await h.call(op, { code: 'AL-2026-00001', by: 'someone' }, { session });
          expect(res.status, `${op}`).toBe(404);
          expect(res.body.code).toBe('not_found');
        }
      }
    });
  });

  describe('alerts:list and alerts:ack commands', () => {
    let db: SourceDatabase;
    let code: string;
    beforeAll(async () => {
      db = await migratedSource();
      const p = createPool(db.url, 1);
      try {
        const { rows } = await p.query<{ id: string }>(`insert into shops (name) values ('CLI shop') returning id`);
        const shop = await loadShopContext(p, rows[0].id);
        const client = await p.connect();
        try {
          const now = new Date('2026-11-21T06:00:00.000Z');
          code = (await recordAlert(client, shop, { ...input('edit token send failed', 'high'), groupUntil: new Date(now.getTime() + 3600_000) }, now)).alert.code;
        } finally {
          client.release();
        }
      } finally {
        await p.end();
      }
    }, 60000);
    afterAll(async () => {
      await db.drop();
    });
    async function cli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
      const env = { ...process.env, LANE: '', DATABASE_URL: db.url, APP_ENV: 'development', ALERT_EMAIL: '', ACCOUNT_EMAIL_MODE: '' };
      try {
        const { stdout, stderr } = await run(process.execPath, ['--conditions=@goldsmith/source', '--import', 'tsx', 'src/observability/cli.ts', ...args], {
          cwd: apiDir,
          env,
        });
        return { code: 0, stdout, stderr };
      } catch (e) {
        const err = e as { code: number; stdout: string; stderr: string };
        return { code: err.code, stdout: err.stdout, stderr: err.stderr };
      }
    }
    it('lists the open alert with UTC and Asia/Kolkata time; acknowledges once, then refuses naming the first acknowledgement', async () => {
      const list = await cli(['alerts-list']);
      expect(list.code).toBe(0);
      expect(list.stdout).toContain(code);
      expect(list.stdout).toContain('2026-11-21T06:00:00.000Z');
      expect(list.stdout).toContain('2026-11-21 11:30');
      expect(list.stdout).toContain('edit token send failed');
      const ack = await cli(['alerts-ack', code, '--by', 'Asha']);
      expect(ack.code).toBe(0);
      expect(ack.stdout).toContain(`Acknowledged ${code} by Asha`);
      const again = await cli(['alerts-ack', code, '--by', 'Kiran']);
      expect(again.code).toBe(1);
      expect(again.stderr).toMatch(new RegExp(`^Error: ${code} was already acknowledged by Asha at `));
      expect((await cli(['alerts-list'])).stdout).toContain('No open alerts.');
      expect((await cli(['alerts-ack', code])).stderr).toContain('alerts-ack needs --by <your name>');
    }, 60000);
  });
});
