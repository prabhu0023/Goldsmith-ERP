/**
 * The operator dashboard (EP-37-S9 AC1-AC5): request and error counts per operation with
 * refusals apart, job runs and failures per job for 24 h and 30 d, sends per message kind,
 * live-delivery and screen-load medians, every time in Asia/Kolkata, and no contract operation a
 * shop session could open it with.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildDashboard, istLabel, renderDashboard } from '../../src/observability/dashboard.js';
import { describeDb } from '../db/db-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
/** 17:30 Asia/Kolkata on 21 Nov 2026. */
const NOW = new Date('2026-11-21T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const before = (hours: number): Date => new Date(NOW.getTime() - hours * HOUR);
describe('istLabel', () => {
  it('AC4: shows a UTC time in Asia/Kolkata', () => {
    expect(istLabel(NOW)).toBe('2026-11-21 17:30 IST');
  });
});
describeDb('EP-37-S9 dashboard', () => {
  let h: UsersHarness;
  beforeAll(async () => {
    h = await startUsersHarness();
    const shopId = h.shop.shopId;
    const metric = (at: Date, operation: string, outcome: string, count: number) =>
      h.pool.query(
        `insert into request_metrics (shop_id, minute, service, operation, outcome, count, total_ms) values ($1, $2, 'api', $3, $4, $5, $6)`,
        [shopId, at, operation, outcome, count, count * 10],
      );
    // 10:10 UTC = 15:40 IST; 06:00 UTC = 11:30 IST.
    await metric(new Date('2026-11-21T10:10:00Z'), 'markLeadLost', 'ok', 5);
    await metric(new Date('2026-11-21T10:10:00Z'), 'markLeadLost', 'refused', 2);
    await metric(new Date('2026-11-21T06:00:00Z'), 'markLeadLost', 'error', 1);
    await metric(new Date('2026-11-21T06:00:00Z'), 'createClientErrorReport', 'ok', 3);
    await metric(before(48), 'markLeadLost', 'ok', 7);
    const run = (code: string, job: string, at: Date, result: string) =>
      h.pool.query(
        `insert into job_runs (shop_id, code, job_name, scheduled_at, started_at, finished_at, attempts, result)
         values ($1, $2, $3, $4, $4, $4, 1, $5)`,
        [shopId, code, job, at, result],
      );
    await run('RUN-2026-90001', 'wishes-9am', before(8.5), 'ok');
    await run('RUN-2026-90002', 'wishes-9am', before(5 * 24 + 8.5), 'failed');
    await run('RUN-2026-90003', 'karigar-overdue', before(11.9), 'failed');
    await run('RUN-2026-90004', 'karigar-overdue', before(20 * 24), 'ok');
    const template = (
      await h.pool.query<{ id: string }>('select id from notification_templates where shop_id = $1 order by kind limit 1', [shopId])
    ).rows[0].id;
    let n = 0;
    const notice = (channel: string, kind: string, status: string, attempts: number, at = before(2)) => {
      n += 1;
      return h.pool.query(
        `insert into notifications (shop_id, code, recipient_user_id, kind, notice_group, source_event_name, source_key, template_id,
                                    channel, status, created_at, attempts, dedupe_key)
         values ($1, $2, $3, $4, 'info', 'test.event', $2, $5, $6, $7, $8, $9, $2)`,
        [shopId, `NT-2026-9${String(n).padStart(4, '0')}`, h.ownerId, kind, template, channel, status, at, attempts],
      );
    };
    await notice('whatsapp', 'edit_token', 'sent', 1);
    await notice('whatsapp', 'edit_token', 'failed', 5);
    await notice('whatsapp', 'wish_birthday', 'delivered', 1);
    await notice('whatsapp', 'wish_anniversary', 'failed', 5);
    await notice('whatsapp', 'broadcast_offer', 'queued', 0);
    await notice('whatsapp', 'lead_late', 'read', 2);
    await notice('email', 'account_activation', 'sent', 1);
    await notice('app', 'lead_late', 'sent', 0);
    await notice('whatsapp', 'wish_birthday', 'sent', 1, before(30 * 24 + 1));
    const timing = (type: string, value: number, extra: { routeId?: string; catchUp?: boolean } = {}) =>
      h.pool.query(
        `insert into client_timings (shop_id, at, type, service, role, event_name, seq, route_id, value_ms, device_type, catch_up)
         values ($1, $2, $3, 'web', 'staff', $4, $5, $6, $7, $8, $9)`,
        [
          shopId,
          before(1),
          type,
          type === 'live_event' ? 'piece.billed' : null,
          type === 'live_event' ? 1 : null,
          extra.routeId ?? null,
          value,
          type === 'screen_load' ? 'mobile' : null,
          extra.catchUp ?? false,
        ],
      );
    for (const v of [200, 400, 600]) await timing('live_event', v);
    await timing('live_event', 90000, { catchUp: true });
    for (const v of [1500, 2500, 2600]) await timing('screen_load', v, { routeId: 'stock-out' });
    await timing('screen_load', 800, { routeId: 'today' });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('AC1: request and error counts per operation for 24 h, refusals apart from errors', async () => {
    const d = await buildDashboard(h.pool, h.shop.shopId, NOW, '24h');
    expect(d.requests.operations).toEqual([
      { service: 'api', operation: 'markLeadLost', total: 8, ok: 5, refused: 2, errors: 1, avgMs: 10 },
      { service: 'api', operation: 'createClientErrorReport', total: 3, ok: 3, refused: 0, errors: 0, avgMs: 10 },
    ]);
    expect(d.requests.clientErrorReports).toBe(3);
    const week = await buildDashboard(h.pool, h.shop.shopId, NOW, '7d');
    expect(week.requests.operations.find((o) => o.operation === 'markLeadLost')?.total).toBe(15);
  });
  it('AC2: runs and failures per job name for 24 hours and 30 days', async () => {
    const day = await buildDashboard(h.pool, h.shop.shopId, NOW, '24h');
    expect(day.jobs.map(({ jobName, runs, ok, failed }) => ({ jobName, runs, ok, failed }))).toEqual([
      { jobName: 'karigar-overdue', runs: 1, ok: 0, failed: 1 },
      { jobName: 'wishes-9am', runs: 1, ok: 1, failed: 0 },
    ]);
    const month = await buildDashboard(h.pool, h.shop.shopId, NOW, '30d');
    expect(month.jobs.map(({ jobName, runs, ok, failed }) => ({ jobName, runs, ok, failed }))).toEqual([
      { jobName: 'karigar-overdue', runs: 2, ok: 1, failed: 1 },
      { jobName: 'wishes-9am', runs: 2, ok: 1, failed: 1 },
    ]);
  });
  it('AC3: attempts, successes and final failures per message kind', async () => {
    const d = await buildDashboard(h.pool, h.shop.shopId, NOW, '30d');
    expect(d.sends).toEqual([
      { channel: 'email', messageKind: 'account_activation', notices: 1, attempts: 1, sent: 1, failed: 0, queued: 0 },
      { channel: 'whatsapp', messageKind: 'alert', notices: 1, attempts: 2, sent: 1, failed: 0, queued: 0 },
      { channel: 'whatsapp', messageKind: 'broadcast', notices: 1, attempts: 0, sent: 0, failed: 0, queued: 1 },
      { channel: 'whatsapp', messageKind: 'edit token', notices: 2, attempts: 6, sent: 1, failed: 1, queued: 0 },
      { channel: 'whatsapp', messageKind: 'wish', notices: 2, attempts: 6, sent: 1, failed: 1, queued: 0 },
    ]);
  });
  it('AC4: the window, series and job times are in Asia/Kolkata', async () => {
    const d = await buildDashboard(h.pool, h.shop.shopId, NOW, '24h');
    expect(d).toMatchObject({ timeZone: 'Asia/Kolkata', from: '2026-11-20 17:30 IST', to: '2026-11-21 17:30 IST' });
    expect(d.requests.series).toEqual([
      { label: '2026-11-21 11:00', total: 4, refused: 0, errors: 1 },
      { label: '2026-11-21 15:00', total: 7, refused: 2, errors: 0 },
    ]);
    expect(d.jobs.find((j) => j.jobName === 'wishes-9am')?.lastRun).toBe('2026-11-21 09:00 IST');
    const week = await buildDashboard(h.pool, h.shop.shopId, NOW, '7d');
    expect(week.requests.series.map((p) => p.label)).toEqual(['2026-11-19', '2026-11-21']);
  });
  it('shows live delivery without catch-up, and screen loads per route against 2 s', async () => {
    const d = await buildDashboard(h.pool, h.shop.shopId, NOW, '24h');
    expect(d.live).toEqual({ samples: 3, medianMs: 400, p90Ms: 560, targetMs: 1000, overTarget: false });
    expect(d.screens).toEqual([
      { routeId: 'stock-out', samples: 3, medianMs: 2500, p90Ms: 2580, targetMs: 2000, overTarget: true },
      { routeId: 'today', samples: 1, medianMs: 800, p90Ms: 800, targetMs: 2000, overTarget: false },
    ]);
    const text = renderDashboard(d).join('\n');
    expect(text).toContain('Dashboard, last 24 hours: 2026-11-20 17:30 IST to 2026-11-21 17:30 IST (times in Asia/Kolkata)');
    for (const panel of ['Requests per operation', 'Client error reports: 3', 'Requests per hour', 'Jobs', 'Sends per message kind', 'Live delivery', 'Screen loads']) {
      expect(text).toContain(panel);
    }
    expect(text).toMatch(/stock-out\s+3\s+2500 ms\s+2580 ms\s+over target/);
  });
  it('AC5: no contract operation opens the dashboards for Sanjay Seth, Rajesh Verma or Lakshmi Devi', async () => {
    const karigar = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Lakshmi Devi', role: 'karigar' }));
    for (const session of [h.owner, h.session, karigar]) {
      for (const op of ['readDashboards', 'readDashboard', 'listRequestMetrics']) {
        const res = await h.call(op, { window: '24h' }, { session });
        expect(res.status, op).toBe(404);
        expect(res.body.code).toBe('not_found');
      }
    }
  });
});
