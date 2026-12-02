/**
 * The uptime check (EP-37-S4), run outside the api by `npm run uptime:check` or `ops:watch`
 * (every minute from cron or launchd locally; in the cloud a canary does it, FU-EP37-03).
 *
 *   - It calls Read Health (`/health`, no session) with a timeout. Anything but a 200 whose
 *     `database` is `up` is a failure: a timeout, no answer, a 503, database down (AC3).
 *   - Each result is appended to `uptime.jsonl` (time, target, status, response time, ok; AC1);
 *     the run of failures is kept in `uptime-state.json`, so each check is a separate process.
 *   - At the configured number of failures in a row exactly one alert is raised for the outage,
 *     naming the target and the time of the first failure (AC2). The alert route emails it even
 *     when the database is down, and records it in ops_alerts when the database answers (AC5).
 *   - The first passing check after an alert sends a recovery notice and resolves the alert (AC4).
 * The target is named by host and path only: no scheme, credentials or query string.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type AlertRoute, alertTime } from './alerts/alert-route.js';

export const UPTIME_LOG = 'uptime.jsonl';
export const UPTIME_STATE = 'uptime-state.json';

export interface UptimeState {
  consecutiveFailures: number;
  /** UTC ISO time of the first failure of the current run of failures. */
  firstFailureAt: string | null;
  /** True once the outage's alert was raised. */
  alertOpen: boolean;
  /** Its ops_alerts code; null when the database could not record it. */
  alertCode: string | null;
}

export interface UptimeCheckOptions {
  /** The Read Health URL. */
  target: string;
  timeoutMs: number;
  failuresBeforeAlert: number;
  /** Folder of uptime.jsonl and uptime-state.json. */
  dir: string;
  route: AlertRoute;
  /** The shop the alert is recorded for; unset = the installation's shop. */
  shopId?: string;
  now?: () => Date;
  fetchFn?: typeof fetch;
}

export interface UptimeResult {
  at: Date;
  target: string;
  ok: boolean;
  status: number | null;
  responseMs: number;
  /** Why the check failed: timeout, unreachable, http_<status> or database_down; null when ok. */
  reason: string | null;
  consecutiveFailures: number;
  alerted: boolean;
  recovered: boolean;
}

const EMPTY_STATE: UptimeState = { consecutiveFailures: 0, firstFailureAt: null, alertOpen: false, alertCode: null };

/** "localhost:4005/health": host and path, nothing else. */
export function targetLabel(target: string): string {
  const u = new URL(target);
  return `${u.host}${u.pathname}`;
}

export function readUptimeState(dir: string): UptimeState {
  try {
    return { ...EMPTY_STATE, ...(JSON.parse(readFileSync(join(dir, UPTIME_STATE), 'utf8')) as Partial<UptimeState>) };
  } catch {
    return { ...EMPTY_STATE };
  }
}

async function probe(options: UptimeCheckOptions): Promise<{ status: number | null; reason: string | null; responseMs: number }> {
  const fetchFn = options.fetchFn ?? fetch;
  const started = performance.now();
  try {
    const res = await fetchFn(options.target, { signal: AbortSignal.timeout(options.timeoutMs) });
    let database: unknown;
    try {
      database = ((await res.json()) as { database?: unknown }).database;
    } catch {
      database = undefined;
    }
    const responseMs = Math.round(performance.now() - started);
    if (res.status !== 200) return { status: res.status, reason: database === 'down' ? 'database_down' : `http_${res.status}`, responseMs };
    if (database !== 'up') return { status: res.status, reason: 'database_down', responseMs };
    return { status: res.status, reason: null, responseMs };
  } catch (err) {
    const responseMs = Math.round(performance.now() - started);
    const name = err instanceof Error ? err.name : '';
    return { status: null, reason: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'unreachable', responseMs };
  }
}

export async function runUptimeCheck(options: UptimeCheckOptions): Promise<UptimeResult> {
  const now = options.now ?? (() => new Date());
  const label = targetLabel(options.target);
  const { status, reason, responseMs } = await probe(options);
  const at = now();
  const ok = reason === null;
  mkdirSync(options.dir, { recursive: true });
  appendFileSync(
    join(options.dir, UPTIME_LOG),
    `${JSON.stringify({ at: at.toISOString(), target: label, status, responseMs, ok, ...(reason ? { reason } : {}) })}\n`,
  );
  const state = readUptimeState(options.dir);
  let alerted = false;
  let recovered = false;
  let next: UptimeState;
  if (ok) {
    if (state.alertOpen) {
      const since = state.firstFailureAt ? new Date(state.firstFailureAt) : at;
      await options.route.recover({
        shopId: options.shopId,
        code: state.alertCode,
        subject: `${label} is back up`,
        message: `${label} answered ok at ${alertTime(at)}, after failing since ${alertTime(since)}.`,
      });
      recovered = true;
    }
    next = { ...EMPTY_STATE };
  } else {
    const firstFailureAt = state.firstFailureAt ?? at.toISOString();
    next = { ...state, consecutiveFailures: state.consecutiveFailures + 1, firstFailureAt };
    if (!state.alertOpen && next.consecutiveFailures >= options.failuresBeforeAlert) {
      const first = new Date(firstFailureAt);
      const raised = await options.route.raise({
        shopId: options.shopId,
        kind: 'uptime_down',
        subject: `${label} is down`,
        severity: 'high',
        message: `${label} failed ${next.consecutiveFailures} health checks in a row; first failure at ${alertTime(first)}; last result: ${reason}.`,
        errorCode: reason,
        ref: label,
        groupKey: `uptime_down:${label}`,
        firstAt: first,
      });
      next = { ...next, alertOpen: true, alertCode: raised.code };
      alerted = true;
    }
  }
  writeFileSync(join(options.dir, UPTIME_STATE), `${JSON.stringify(next)}\n`);
  return { at, target: label, ok, status, responseMs, reason, consecutiveFailures: next.consecutiveFailures, alerted, recovered };
}
