/**
 * Retention of operational data (EP-37-S11): once a day (03:30 Asia/Kolkata) the `ops-retention`
 * job deletes, for its shop, what is older than LOG_RETENTION_DAYS (default 30):
 *   - client_timings by `at`;
 *   - request_metrics by `minute`;
 *   - ops_alerts that are no longer open (acknowledged or resolved), by `last_at`. An open alert
 *     is kept however old it is, so nothing waiting on the developer disappears.
 * It ends with one log line of counts. The audit log (audit_entries, EP-06) is not an
 * application log and is never touched (AC4). The stdout log lines themselves are kept by the
 * log store's retention policy in the cloud (FU-EP37-01); `ops:watch` prunes uptime.jsonl
 * with `pruneUptimeLog`.
 *
 * Only the scheduler runs it; there is no contract operation. `runOpsRetention` is the manual
 * trigger for tests.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { DEFAULT_LOG_RETENTION_DAYS } from '../config.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import { defaultLogger, type Logger } from './logger.js';
import { UPTIME_LOG } from './uptime-check.js';
export const OPS_RETENTION_JOB = 'ops-retention';
const DAY_MS = 24 * 60 * 60 * 1000;
export interface OpsRetentionCounts {
  clientTimings: number;
  requestMetrics: number;
  alerts: number;
}
/** The time before which operational rows are deleted. */
export const retentionCutoff = (now: Date, days: number): Date => new Date(now.getTime() - days * DAY_MS);
/** Delete the shop's operational rows older than `days`; returns how many of each went. */
export async function runOpsRetention(client: pg.Pool | pg.PoolClient, shopId: string, now: Date, days: number): Promise<OpsRetentionCounts> {
  const cutoff = retentionCutoff(now, days);
  const timings = await client.query('delete from client_timings where shop_id = $1 and at < $2', [shopId, cutoff]);
  const metrics = await client.query('delete from request_metrics where shop_id = $1 and minute < $2', [shopId, cutoff]);
  const alerts = await client.query(`delete from ops_alerts where shop_id = $1 and status <> 'open' and last_at < $2`, [shopId, cutoff]);
  return { clientTimings: timings.rowCount ?? 0, requestMetrics: metrics.rowCount ?? 0, alerts: alerts.rowCount ?? 0 };
}
export interface OpsRetentionOptions {
  /** LOG_RETENTION_DAYS; default 30. */
  retentionDays?: number;
  logger?: Logger;
}
export function opsRetentionJob({ retentionDays = DEFAULT_LOG_RETENTION_DAYS, logger = defaultLogger }: OpsRetentionOptions = {}): JobDefinition {
  return {
    name: OPS_RETENTION_JOB,
    label: 'observability retention',
    schedule: { kind: 'daily', hour: 3, minute: 30 },
    maxAttempts: 3,
    async handler(tx, ctx) {
      const deleted = await runOpsRetention(tx.client, ctx.shop.shopId, ctx.now, retentionDays);
      logger.line({ service: 'jobs', operation: OPS_RETENTION_JOB, outcome: 'ok', detail: { retentionDays, deleted } });
    },
  };
}
/**
 * Keep only the uptime.jsonl lines in `dir` from the last `days` days; returns the lines removed.
 * A line without a readable time is kept. A missing file is nothing to prune.
 */
export function pruneUptimeLog(dir: string, now: Date, days: number): number {
  const file = join(dir, UPTIME_LOG);
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return 0;
  }
  const cutoff = retentionCutoff(now, days).getTime();
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  const kept = lines.filter((l) => {
    try {
      const at = Date.parse((JSON.parse(l) as { at?: string }).at ?? '');
      return Number.isNaN(at) || at >= cutoff;
    } catch {
      return true;
    }
  });
  const removed = lines.length - kept.length;
  if (removed > 0) writeFileSync(file, kept.length > 0 ? `${kept.join('\n')}\n` : '');
  return removed;
}
