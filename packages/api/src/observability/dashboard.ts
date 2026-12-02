/**
 * The operator dashboard (EP-37-S9), printed by `npm run ops:dashboard [-- --window 24h|7d|30d]
 * [--json]` from the product database; in the cloud CloudWatch dashboards take its place
 * (FU-EP37-04). There is no contract operation and no screen, so no shop session can open it
 * (AC5): it needs the database connection itself. Every time shown is in Asia/Kolkata (AC4).
 *
 * Panels, for the chosen window (default the last 24 hours):
 *   - Requests (request_metrics): count, refused and errors per operation, refusals apart from
 *     errors (AC1), with an hourly series for 24 h and a daily one for 7 d / 30 d. The count of
 *     createClientErrorReport calls is shown as client error reports.
 *   - Jobs (job_runs): runs, ok and failures per job name (AC2).
 *   - Sends (notifications): notices, attempts, sent, final failures and still queued per channel
 *     and message kind; a WhatsApp notice is named by its message kind (edit token, wish,
 *     broadcast, alert; AC3), an email by its notice kind.
 *   - Live delivery (client_timings live_event, catch-up left out): median and p90 against 1 s.
 *   - Screen loads (client_timings screen_load): median and p90 per route against 2 s, marked
 *     `over target` when the median is over it (EP-37-S8, answered).
 * Figures are counts and durations only: no names, phones or entity ids.
 */
import { formatShopTime, SHOP_TIME_ZONE, sendMessageKind } from '@goldsmith/shared';
import type pg from 'pg';
export const DASHBOARD_WINDOWS = ['24h', '7d', '30d'] as const;
export type DashboardWindow = (typeof DASHBOARD_WINDOWS)[number];
export const LIVE_TARGET_MS = 1000;
export const SCREEN_TARGET_MS = 2000;
export const CLIENT_ERROR_REPORT_OPERATION = 'createClientErrorReport';
const HOUR_MS = 60 * 60 * 1000;
const WINDOW_MS: Record<DashboardWindow, number> = { '24h': 24 * HOUR_MS, '7d': 7 * 24 * HOUR_MS, '30d': 30 * 24 * HOUR_MS };
const WINDOW_TEXT: Record<DashboardWindow, string> = { '24h': 'last 24 hours', '7d': 'last 7 days', '30d': 'last 30 days' };
export interface OperationFigures {
  service: string;
  operation: string;
  total: number;
  ok: number;
  refused: number;
  errors: number;
  avgMs: number;
}
export interface SeriesPoint {
  /** Asia/Kolkata hour (`2026-11-21 14:00`) or day (`2026-11-21`). */
  label: string;
  total: number;
  refused: number;
  errors: number;
}
export interface JobFigures {
  jobName: string;
  runs: number;
  ok: number;
  failed: number;
  /** Asia/Kolkata time of the newest run in the window. */
  lastRun: string;
}
export interface SendFigures {
  channel: string;
  messageKind: string;
  notices: number;
  attempts: number;
  sent: number;
  failed: number;
  queued: number;
}
export interface TimingFigures {
  samples: number;
  medianMs: number | null;
  p90Ms: number | null;
  targetMs: number;
  overTarget: boolean;
}
export interface Dashboard {
  window: DashboardWindow;
  timeZone: typeof SHOP_TIME_ZONE;
  /** Asia/Kolkata times of the window's start and end. */
  from: string;
  to: string;
  requests: { operations: OperationFigures[]; series: SeriesPoint[]; clientErrorReports: number };
  jobs: JobFigures[];
  sends: SendFigures[];
  live: TimingFigures;
  screens: (TimingFigures & { routeId: string })[];
}
/** `2026-11-21 14:05 IST`: a time as the dashboard shows it. */
export const istLabel = (at: Date): string => `${formatShopTime(at.getTime()).slice(0, 16).replace('T', ' ')} IST`;
export function isDashboardWindow(text: string): text is DashboardWindow {
  return (DASHBOARD_WINDOWS as readonly string[]).includes(text);
}
const num = (v: unknown): number => Number(v ?? 0);
const ms = (v: unknown): number | null => (v === null || v === undefined ? null : Math.round(Number(v)));
function timing(row: { samples: unknown; median: unknown; p90: unknown }, targetMs: number): TimingFigures {
  const medianMs = num(row.samples) > 0 ? ms(row.median) : null;
  return {
    samples: num(row.samples),
    medianMs,
    p90Ms: num(row.samples) > 0 ? ms(row.p90) : null,
    targetMs,
    overTarget: medianMs !== null && medianMs > targetMs,
  };
}
export async function buildDashboard(pool: pg.Pool | pg.PoolClient, shopId: string, now: Date, window: DashboardWindow = '24h'): Promise<Dashboard> {
  const from = new Date(now.getTime() - WINDOW_MS[window]);
  const args = [shopId, from, now];
  const bucket = window === '24h' ? `'YYYY-MM-DD HH24:00'` : `'YYYY-MM-DD'`;
  const unit = window === '24h' ? 'hour' : 'day';
  const operations = await pool.query(
    `select service, operation, sum(count) as total,
            sum(count) filter (where outcome = 'ok') as ok,
            sum(count) filter (where outcome = 'refused') as refused,
            sum(count) filter (where outcome = 'error') as errors,
            sum(total_ms) as total_ms
       from request_metrics where shop_id = $1 and minute >= $2 and minute <= $3
      group by service, operation order by sum(count) desc, operation`,
    args,
  );
  const series = await pool.query(
    `select to_char(date_trunc('${unit}', minute at time zone '${SHOP_TIME_ZONE}'), ${bucket}) as label, sum(count) as total,
            sum(count) filter (where outcome = 'refused') as refused, sum(count) filter (where outcome = 'error') as errors
       from request_metrics where shop_id = $1 and minute >= $2 and minute <= $3
      group by 1 order by 1`,
    args,
  );
  const jobs = await pool.query(
    `select job_name, count(*) as runs, count(*) filter (where result = 'ok') as ok,
            count(*) filter (where result = 'failed') as failed, max(started_at) as last_run
       from job_runs where shop_id = $1 and started_at >= $2 and started_at <= $3
      group by job_name order by job_name`,
    args,
  );
  const sends = await pool.query<{ channel: string; kind: string; notices: string; attempts: string; sent: string; failed: string; queued: string }>(
    `select channel, kind, count(*) as notices, sum(attempts) as attempts,
            count(*) filter (where status in ('sent', 'delivered', 'read')) as sent,
            count(*) filter (where status = 'failed') as failed,
            count(*) filter (where status = 'queued') as queued
       from notifications where shop_id = $1 and channel in ('whatsapp', 'email') and created_at >= $2 and created_at <= $3
      group by channel, kind`,
    args,
  );
  const live = await pool.query(
    `select count(*) as samples, percentile_cont(0.5) within group (order by value_ms) as median,
            percentile_cont(0.9) within group (order by value_ms) as p90
       from client_timings where shop_id = $1 and type = 'live_event' and not catch_up and at >= $2 and at <= $3`,
    args,
  );
  const screens = await pool.query(
    `select route_id, count(*) as samples, percentile_cont(0.5) within group (order by value_ms) as median,
            percentile_cont(0.9) within group (order by value_ms) as p90
       from client_timings where shop_id = $1 and type = 'screen_load' and at >= $2 and at <= $3
      group by route_id order by route_id`,
    args,
  );
  const sendRows = new Map<string, SendFigures>();
  for (const r of sends.rows) {
    const messageKind = r.channel === 'whatsapp' ? sendMessageKind(r.kind) : r.kind;
    const key = `${r.channel}|${messageKind}`;
    const s = sendRows.get(key) ?? { channel: r.channel, messageKind, notices: 0, attempts: 0, sent: 0, failed: 0, queued: 0 };
    s.notices += num(r.notices);
    s.attempts += num(r.attempts);
    s.sent += num(r.sent);
    s.failed += num(r.failed);
    s.queued += num(r.queued);
    sendRows.set(key, s);
  }
  const opRows: OperationFigures[] = operations.rows.map((r) => ({
    service: r.service,
    operation: r.operation,
    total: num(r.total),
    ok: num(r.ok),
    refused: num(r.refused),
    errors: num(r.errors),
    avgMs: num(r.total) > 0 ? Math.round(num(r.total_ms) / num(r.total)) : 0,
  }));
  return {
    window,
    timeZone: SHOP_TIME_ZONE,
    from: istLabel(from),
    to: istLabel(now),
    requests: {
      operations: opRows,
      series: series.rows.map((r) => ({ label: r.label, total: num(r.total), refused: num(r.refused), errors: num(r.errors) })),
      clientErrorReports: opRows.filter((o) => o.operation === CLIENT_ERROR_REPORT_OPERATION).reduce((n, o) => n + o.ok, 0),
    },
    jobs: jobs.rows.map((r) => ({ jobName: r.job_name, runs: num(r.runs), ok: num(r.ok), failed: num(r.failed), lastRun: istLabel(r.last_run) })),
    sends: [...sendRows.values()].sort((a, b) => a.channel.localeCompare(b.channel) || a.messageKind.localeCompare(b.messageKind)),
    live: timing(live.rows[0], LIVE_TARGET_MS),
    screens: screens.rows.map((r) => ({ routeId: r.route_id ?? '(none)', ...timing(r, SCREEN_TARGET_MS) })),
  };
}
function table(rows: string[][]): string[] {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => row[i].length)));
  return rows.map((row) => row.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd());
}
const msText = (v: number | null): string => (v === null ? '-' : `${v} ms`);
/** The dashboard as text lines, one panel after another. */
export function renderDashboard(d: Dashboard): string[] {
  const out: string[] = [`Dashboard, ${WINDOW_TEXT[d.window]}: ${d.from} to ${d.to} (times in ${d.timeZone})`, ''];
  const panel = (title: string, rows: string[][], empty: string) => {
    out.push(title);
    out.push(...(rows.length > 1 ? table(rows) : [`  ${empty}`]), '');
  };
  panel(
    'Requests per operation (refused = answered with a refusal, errors = server errors)',
    [
      ['Service', 'Operation', 'Requests', 'OK', 'Refused', 'Errors', 'Avg'],
      ...d.requests.operations.map((o) => [o.service, o.operation, String(o.total), String(o.ok), String(o.refused), String(o.errors), `${o.avgMs} ms`]),
    ],
    'No requests recorded.',
  );
  out.push(`Client error reports: ${d.requests.clientErrorReports}`, '');
  panel(
    `Requests per ${d.window === '24h' ? 'hour' : 'day'} (${d.timeZone})`,
    [['Time (IST)', 'Requests', 'Refused', 'Errors'], ...d.requests.series.map((p) => [p.label, String(p.total), String(p.refused), String(p.errors)])],
    'No requests recorded.',
  );
  panel(
    'Jobs',
    [['Job', 'Runs', 'OK', 'Failed', 'Last run (IST)'], ...d.jobs.map((j) => [j.jobName, String(j.runs), String(j.ok), String(j.failed), j.lastRun])],
    'No job runs recorded.',
  );
  panel(
    'Sends per message kind (failed = final failure after every retry)',
    [
      ['Channel', 'Message kind', 'Notices', 'Attempts', 'Sent', 'Failed', 'Queued'],
      ...d.sends.map((s) => [s.channel, s.messageKind, String(s.notices), String(s.attempts), String(s.sent), String(s.failed), String(s.queued)]),
    ],
    'No sends recorded.',
  );
  const l = d.live;
  out.push(
    'Live delivery (catch-up after a reconnect left out)',
    `  ${l.samples} samples, median ${msText(l.medianMs)}, p90 ${msText(l.p90Ms)}, target ${l.targetMs} ms${l.overTarget ? ', over target' : ''}`,
    '',
  );
  panel(
    `Screen loads (target ${SCREEN_TARGET_MS} ms)`,
    [
      ['Route', 'Samples', 'Median', 'p90', ''],
      ...d.screens.map((s) => [s.routeId, String(s.samples), msText(s.medianMs), msText(s.p90Ms), s.overTarget ? 'over target' : '']),
    ],
    'No screen loads recorded.',
  );
  return out;
}
