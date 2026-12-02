/**
 * The outside-app watcher and alert commands (EP-37-S4, S6, S10), run via npm scripts:
 *   uptime-check            one Read Health check (npm run uptime:check); exit 1 when it failed
 *   missed-runs             raise job_missed for every scheduled job that did not run; exit 1 when one did not
 *   ops-watch               uptime check, missed runs, live-delivery median, then resend unacknowledged high alerts
 *                           (npm run ops:watch, every minute)
 *   alerts-list [--all]     open alerts (or every alert), newest first (npm run alerts:list)
 *   alerts-ack <code> --by <name>   acknowledge an open alert once (npm run alerts:ack)
 *   dashboard [--window 24h|7d|30d] [--json]   request, job, send, live and screen panels in Asia/Kolkata
 *                           (npm run ops:dashboard)
 * Reads DATABASE_URL, APP_ENV, LANE, ALERT_*, UPTIME_*, JOB_MISSED_GRACE_MINUTES, LIVE_LATENCY_*, LOG_RETENTION_DAYS,
 * OBSERVABILITY_DIR and the
 * email sender settings (watch-env.ts). It runs apart from the api process, so an api or scheduler
 * outage is still reported. Exit code 0 on success, 1 with a one-line error otherwise.
 */
import { formatShopTime } from '@goldsmith/shared';
import { parseArgs } from 'node:util';
import type pg from 'pg';
import { createPool } from '../db/connection.js';
import { redactErrorText } from '../jobs/redact-error-text.js';
import { systemClock } from '../pipeline/server-clock.js';
import { type AlertRoute, createAlertRoute, installationShopId, resendDueAlerts } from './alerts/alert-route.js';
import { acknowledgeAlert, listAlerts } from './alerts/alert-store.js';
import { buildDashboard, DASHBOARD_WINDOWS, isDashboardWindow, renderDashboard } from './dashboard.js';
import { checkLiveLatencyAll } from './live-latency.js';
import { createLogger } from './logger.js';
import { checkMissedRuns } from './missed-runs.js';
import { pruneUptimeLog } from './ops-retention.js';
import { runUptimeCheck } from './uptime-check.js';
import { readWatchEnv, type WatchEnv } from './watch-env.js';

const COMMANDS = ['uptime-check', 'missed-runs', 'ops-watch', 'alerts-list', 'alerts-ack', 'dashboard'];

function table(rows: string[][]): void {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => row[i].length)));
  for (const row of rows) console.log(row.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd());
}

const ist = (at: Date): string => formatShopTime(at.getTime()).slice(0, 16).replace('T', ' ');

async function uptime(env: WatchEnv, route: AlertRoute): Promise<boolean> {
  const r = await runUptimeCheck({
    target: env.uptimeTargetUrl,
    timeoutMs: env.uptimeTimeoutMs,
    failuresBeforeAlert: env.uptimeFailuresBeforeAlert,
    dir: env.laneDir,
    route,
  });
  if (r.ok) {
    console.log(`Uptime ok: ${r.target} answered ${r.status} in ${r.responseMs} ms${r.recovered ? '; recovery notice sent' : ''}.`);
  } else {
    console.log(
      `Uptime FAIL: ${r.target} ${r.reason} (${r.consecutiveFailures} in a row, alert after ${env.uptimeFailuresBeforeAlert})${r.alerted ? '; alert raised' : ''}.`,
    );
  }
  return r.ok;
}

async function missedRuns(env: WatchEnv, pool: pg.Pool, route: AlertRoute): Promise<number> {
  const missed = await checkMissedRuns({ pool, route, now: systemClock.now(), graceMinutes: env.jobMissedGraceMinutes });
  for (const m of missed) console.log(`Missed run: ${m.message}`);
  if (missed.length === 0) console.log('No missed runs.');
  return missed.length;
}

async function main(command: string | undefined, args: string[]): Promise<void> {
  if (command === undefined || !COMMANDS.includes(command)) {
    throw new Error(`Unknown command ${command ?? '(none)'}; use ${COMMANDS.join(', ')}`);
  }
  const { values, positionals } = parseArgs({
    args,
    options: { all: { type: 'boolean' }, by: { type: 'string' }, window: { type: 'string' }, json: { type: 'boolean' } },
    allowPositionals: true,
    strict: true,
  });
  const wanted = command === 'alerts-ack' ? 1 : 0;
  if (positionals.length !== wanted) {
    throw new Error(command === 'alerts-ack' ? 'alerts-ack needs one alert code, e.g. AL-2026-00001' : `Unexpected argument ${positionals[0]}`);
  }
  const window = values.window ?? '24h';
  if (!isDashboardWindow(window)) throw new Error(`--window must be ${DASHBOARD_WINDOWS.join(', ')}`);
  const env = readWatchEnv();
  const pool = createPool(env.databaseUrl, 2, { connectTimeoutMs: 5000, queryTimeoutMs: 15000 });
  // A dropped idle connection must not crash the watcher; the next query reports it.
  pool.on('error', () => {});
  const route = createAlertRoute({
    pool,
    email: env.email,
    alertEmail: env.alertEmail,
    // Log lines go to stderr, so the command's own output stays readable.
    logger: createLogger({ write: (l) => process.stderr.write(`${l}\n`) }),
    clock: systemClock,
    groupMinutes: env.alertGroupMinutes,
    environment: env.appEnv,
  });
  try {
    if (command === 'uptime-check') {
      if (!(await uptime(env, route))) throw new Error('The uptime check failed');
    } else if (command === 'missed-runs') {
      const n = await missedRuns(env, pool, route);
      if (n > 0) throw new Error(`${n} scheduled job run(s) missed, listed above`);
    } else if (command === 'ops-watch') {
      const problems: string[] = [];
      const step = async (name: string, fn: () => Promise<unknown>) => {
        try {
          await fn();
        } catch (e) {
          problems.push(`${name}: ${redactErrorText(e)}`);
          console.log(`${name} could not run: ${redactErrorText(e)}`);
        }
      };
      await step('uptime check', () => uptime(env, route));
      await step('missed-run check', () => missedRuns(env, pool, route));
      await step('live-latency check', async () => {
        const results = await checkLiveLatencyAll(pool, systemClock.now(), {
          route,
          windowMinutes: env.liveLatencyWindowMinutes,
          minSamples: env.liveLatencyMinSamples,
        });
        for (const r of results.filter((x) => x.alerted)) console.log(`Live delivery slow: median ${r.medianMs} ms over ${r.samples} samples; alert raised.`);
      });
      await step('alert resend', async () => {
        const sent = await resendDueAlerts(pool, route, systemClock.now(), env.alertResendMinutes);
        if (sent.length > 0) console.log(`Resent ${sent.length} unacknowledged high alert(s): ${sent.join(', ')}.`);
      });
      await step('uptime log prune', async () => {
        const removed = pruneUptimeLog(env.laneDir, systemClock.now(), env.logRetentionDays);
        if (removed > 0) console.log(`Pruned ${removed} uptime result(s) older than ${env.logRetentionDays} days.`);
      });
      if (problems.length > 0) throw new Error(`ops-watch: ${problems[0]}`);
    } else {
      const shopId = await installationShopId(pool);
      if (shopId === null) throw new Error(`The database has no shop yet, so it holds no ${command === 'dashboard' ? 'figures' : 'alerts'}`);
      if (command === 'dashboard') {
        const dashboard = await buildDashboard(pool, shopId, systemClock.now(), window);
        console.log(values.json ? JSON.stringify(dashboard, null, 2) : renderDashboard(dashboard).join('\n'));
      } else if (command === 'alerts-list') {
        const alerts = await listAlerts(pool, { shopId }, { all: values.all, limit: 100 });
        if (alerts.length === 0) {
          console.log(values.all ? 'No alerts recorded.' : 'No open alerts.');
          return;
        }
        table([
          ['Last (UTC)', 'Last (Asia/Kolkata)', 'Code', 'Kind', 'Severity', 'Status', 'Count', 'Subject', 'Message'],
          ...alerts.map((a) => [
            a.lastAt.toISOString(),
            ist(a.lastAt),
            a.code,
            a.kind,
            a.severity,
            a.acknowledgedBy ? `${a.status} by ${a.acknowledgedBy}` : a.status,
            String(a.count),
            a.subject,
            a.message,
          ]),
        ]);
      } else {
        const code = positionals[0];
        const by = values.by?.trim();
        if (!by) throw new Error('alerts-ack needs --by <your name>');
        const r = await acknowledgeAlert(pool, { shopId }, code, by, systemClock.now());
        if (r.result === 'not_found') throw new Error(`There is no alert ${code}`);
        if (r.result === 'already') {
          const a = r.alert;
          throw new Error(
            a.acknowledgedAt
              ? `${code} was already acknowledged by ${a.acknowledgedBy} at ${a.acknowledgedAt.toISOString()} (${ist(a.acknowledgedAt)} Asia/Kolkata); that acknowledgement is kept`
              : `${code} is already ${a.status}`,
          );
        }
        const at = r.alert.acknowledgedAt as Date;
        console.log(`Acknowledged ${code} by ${by} at ${at.toISOString()} (${ist(at)} Asia/Kolkata).`);
      }
    }
  } finally {
    await pool.end();
  }
}

main(process.argv[2], process.argv.slice(3)).then(
  () => process.exit(0),
  (e: unknown) => {
    console.error(`Error: ${redactErrorText(e)}`.split('\n')[0]);
    process.exit(1);
  },
);
