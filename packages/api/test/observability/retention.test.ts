/**
 * Retention of operational data (EP-37-S11): the daily ops-retention job deletes client timings,
 * request metrics and closed alerts older than LOG_RETENTION_DAYS (AC1, AC2), keeps newer ones
 * and open alerts (AC3), and never touches the audit log (AC4). ops:watch prunes uptime.jsonl.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { productionJobs } from '../../src/jobs/production-jobs.js';
import { OPS_RETENTION_JOB, opsRetentionJob, pruneUptimeLog } from '../../src/observability/ops-retention.js';
import { describeDb } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { captureLogger } from './log-capture.js';
const DAY = 24 * 60 * 60 * 1000;
/** 03:30 Asia/Kolkata on 21 Nov 2026: the job's daily time. */
const RUN_AT = new Date('2026-11-20T22:00:00.000Z');
const daysBefore = (days: number): Date => new Date(RUN_AT.getTime() - days * DAY);
describe('ops-retention job definition', () => {
  it('runs daily at 03:30 Asia/Kolkata and is one of the production jobs', () => {
    const job = opsRetentionJob();
    expect(job).toMatchObject({ name: OPS_RETENTION_JOB, label: 'observability retention', schedule: { kind: 'daily', hour: 3, minute: 30 } });
    expect(productionJobs.map((j) => j.name)).toContain(OPS_RETENTION_JOB);
  });
});
describeDb('EP-37-S11 retention', () => {
  let h: Harness;
  const count = async (sql: string): Promise<number> => Number((await h.pool.query(sql, [h.shop.shopId])).rows[0].n);
  const auditChecksum = async () =>
    (
      await h.pool.query<{ n: string; sum: string | null }>(
        `select count(*) as n, md5(string_agg(id::text || at::text || kind || summary, ',' order by id)) as sum
           from audit_entries where shop_id = $1`,
        [h.shop.shopId],
      )
    ).rows[0];
  beforeAll(async () => {
    h = await startHarness();
    const shopId = h.shop.shopId;
    for (const [days, value] of [
      [31, 100],
      [29, 200],
    ]) {
      await h.pool.query(
        `insert into client_timings (shop_id, at, type, service, role, route_id, value_ms, device_type)
         values ($1, $2, 'screen_load', 'web', 'staff', 'today', $3, 'mobile')`,
        [shopId, daysBefore(days), value],
      );
      await h.pool.query(
        `insert into request_metrics (shop_id, minute, service, operation, outcome, count, total_ms)
         values ($1, date_trunc('minute', $2::timestamptz), 'api', 'markLeadLost', 'ok', $3, 10)`,
        [shopId, daysBefore(days), value],
      );
    }
    const alert = (code: string, status: string, lastAt: Date) =>
      h.pool.query(
        `insert into ops_alerts (shop_id, code, kind, subject, severity, message, group_key, group_until, first_at, last_at, status)
         values ($1, $2, 'job_failed', 'job wishes-9am failed', 'normal', 'boom', $2, $3, $3, $3, $4)`,
        [shopId, code, lastAt, status],
      );
    await alert('AL-2026-90001', 'acknowledged', daysBefore(40));
    await alert('AL-2026-90002', 'resolved', daysBefore(31));
    await alert('AL-2026-90003', 'open', daysBefore(60));
    await alert('AL-2026-90004', 'resolved', daysBefore(5));
    // Audit entries far older than the period: the cleanup must leave them as they are.
    await h.pool.query(
      `insert into audit_entries (shop_id, at, actor_id, actor_name, actor_role, kind, summary, entity_type, entity_id)
       values ($1, $2, $3, 'Rajesh Verma', 'staff', 'stock_out', 'old entry', 'stock_out', 'SO-1'),
              ($1, $4, $3, 'Rajesh Verma', 'staff', 'stock_out', 'recent entry', 'stock_out', 'SO-2')`,
      [shopId, daysBefore(400), h.userId, daysBefore(1)],
    );
  });
  afterAll(async () => {
    await h?.close();
  });
  it('AC1-AC4: the scheduled run deletes what is older than 30 days, keeps the rest and the audit log', async () => {
    const before = await auditChecksum();
    expect(Number(before.n)).toBe(2);
    const capture = captureLogger();
    const ran = await makeScheduler(h.pool, manualClock(RUN_AT), h.shop, [opsRetentionJob({ retentionDays: 30, logger: capture.logger })]).tick();
    expect(ran).toBe(1);
    // AC1, AC2: nothing older than the period is left to find.
    expect(await count('select count(*) as n from client_timings where shop_id = $1')).toBe(1);
    expect((await h.pool.query('select value_ms from client_timings where shop_id = $1', [h.shop.shopId])).rows).toEqual([{ value_ms: 200 }]);
    expect((await h.pool.query('select count from request_metrics where shop_id = $1', [h.shop.shopId])).rows).toEqual([{ count: 200 }]);
    // AC3: a newer closed alert and an open alert of any age are kept.
    const alerts = await h.pool.query<{ code: string }>('select code from ops_alerts where shop_id = $1 order by code', [h.shop.shopId]);
    expect(alerts.rows.map((r) => r.code)).toEqual(['AL-2026-90003', 'AL-2026-90004']);
    // AC4: the audit log is not touched.
    expect(await auditChecksum()).toEqual(before);
    const line = capture.lines().find((l) => l.operation === OPS_RETENTION_JOB);
    expect(line).toMatchObject({ service: 'jobs', outcome: 'ok', detail: { retentionDays: 30, deleted: { clientTimings: 1, requestMetrics: 1, alerts: 2 } } });
  });
});
describe('uptime.jsonl pruning', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ep37-uptime-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  it('keeps results from the last 30 days and removes older ones', () => {
    const lines = [31, 30.5, 29, 1].map((d) => JSON.stringify({ at: daysBefore(d).toISOString(), target: 'localhost:4005/health', ok: true }));
    writeFileSync(join(dir, 'uptime.jsonl'), `${lines.join('\n')}\n`);
    expect(pruneUptimeLog(dir, RUN_AT, 30)).toBe(2);
    expect(readFileSync(join(dir, 'uptime.jsonl'), 'utf8')).toBe(`${lines.slice(2).join('\n')}\n`);
    expect(pruneUptimeLog(dir, RUN_AT, 30)).toBe(0);
  });
  it('treats a missing file as nothing to prune', () => {
    expect(pruneUptimeLog(join(dir, 'none'), RUN_AT, 30)).toBe(0);
  });
});
