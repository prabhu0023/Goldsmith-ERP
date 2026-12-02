/**
 * The environment the outside-app watcher needs (EP-37-S4, S6, S7, S10: npm run uptime:check,
 * ops:watch, alerts:list, alerts:ack, ops:dashboard). Errors name the variable, never its value. DATABASE_URL,
 * APP_ENV and LANE come through readDbEnv (so the lane's database name is applied), like the
 * EP-38 backup commands; the alert email goes out through the same sender settings as the api
 * (ACCOUNT_EMAIL_MODE, GMAIL_USER, GMAIL_APP_PASSWORD).
 */
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AppEnv, DEFAULT_ALERT_GROUP_MINUTES, DEFAULT_LOG_RETENTION_DAYS } from '../config.js';
import { readDbEnv } from '../db/db-env.js';
import { laneApiPort } from '../lane.js';
import { disabledEmailSender, type EmailSender, gmailEmailSender, StubEmailSender } from '../notifications/email-sender.js';

type Env = Record<string, string | undefined>;

export const DEFAULT_ALERT_RESEND_MINUTES = 60;
export const DEFAULT_UPTIME_FAILURES_BEFORE_ALERT = 3;
export const DEFAULT_UPTIME_TIMEOUT_MS = 5000;
export const DEFAULT_JOB_MISSED_GRACE_MINUTES = 30;
export const DEFAULT_LIVE_LATENCY_WINDOW_MINUTES = 15;
export const DEFAULT_LIVE_LATENCY_MIN_SAMPLES = 20;

/** Works from src/observability (tsx) and dist/observability (built): the repository root is four folders up. */
const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

export interface WatchEnv {
  databaseUrl: string;
  appEnv: AppEnv;
  lane: string | undefined;
  alertEmail: string | undefined;
  email: EmailSender;
  alertGroupMinutes: number;
  alertResendMinutes: number;
  uptimeTargetUrl: string;
  uptimeFailuresBeforeAlert: number;
  uptimeTimeoutMs: number;
  jobMissedGraceMinutes: number;
  /** The live-delivery median window and the samples it needs (EP-37-S7 AC3). */
  liveLatencyWindowMinutes: number;
  liveLatencyMinSamples: number;
  /** LOG_RETENTION_DAYS: uptime.jsonl lines older than this are pruned (EP-37-S11). */
  logRetentionDays: number;
  /** `<OBSERVABILITY_DIR>/<lane or default>`: uptime.jsonl and uptime-state.json. */
  laneDir: string;
}

function readInteger(env: Env, name: string, fallback: number, min: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min) throw new Error(`${name} must be a whole number of at least ${min}`);
  return Number(raw);
}

function emailSenderOf(env: Env, appEnv: AppEnv): EmailSender {
  const mode = env.ACCOUNT_EMAIL_MODE?.trim();
  if (mode === 'gmail') {
    const user = env.GMAIL_USER?.trim();
    const appPassword = env.GMAIL_APP_PASSWORD?.trim();
    if (!user) throw new Error('GMAIL_USER is required when ACCOUNT_EMAIL_MODE=gmail');
    if (!appPassword) throw new Error('GMAIL_APP_PASSWORD is required when ACCOUNT_EMAIL_MODE=gmail');
    return gmailEmailSender({ user, appPassword });
  }
  if (mode !== undefined && mode !== '' && mode !== 'stub') throw new Error('ACCOUNT_EMAIL_MODE must be stub, gmail or unset');
  if (appEnv === 'production') return disabledEmailSender;
  return new StubEmailSender();
}

export interface AlertSenderEnv {
  alertEmail: string | undefined;
  email: EmailSender;
  alertGroupMinutes: number;
}

/** ALERT_EMAIL, ALERT_GROUP_MINUTES and the email sender: what any command needs to raise an alert. */
export function readAlertSenderEnv(appEnv: AppEnv, env: Env = process.env): AlertSenderEnv {
  const alertEmail = env.ALERT_EMAIL?.trim() || undefined;
  if (alertEmail !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alertEmail)) throw new Error('ALERT_EMAIL must be an email address');
  return {
    alertEmail,
    email: emailSenderOf(env, appEnv),
    alertGroupMinutes: readInteger(env, 'ALERT_GROUP_MINUTES', DEFAULT_ALERT_GROUP_MINUTES, 1),
  };
}

export function readWatchEnv(env: Env = process.env): WatchEnv {
  const { databaseUrl, appEnv, lane } = readDbEnv(env);
  const sender = readAlertSenderEnv(appEnv, env);
  const target = env.UPTIME_TARGET_URL?.trim() || `http://localhost:${laneApiPort(lane)}/health`;
  if (!URL.canParse(target)) throw new Error('UPTIME_TARGET_URL must be an absolute URL, e.g. http://localhost:4000/health');
  const base = env.OBSERVABILITY_DIR?.trim() ? resolve(env.OBSERVABILITY_DIR.trim()) : join(REPO_ROOT, '.observability');
  return {
    databaseUrl,
    appEnv,
    lane,
    ...sender,
    alertResendMinutes: readInteger(env, 'ALERT_RESEND_MINUTES', DEFAULT_ALERT_RESEND_MINUTES, 1),
    uptimeTargetUrl: target,
    uptimeFailuresBeforeAlert: readInteger(env, 'UPTIME_FAILURES_BEFORE_ALERT', DEFAULT_UPTIME_FAILURES_BEFORE_ALERT, 1),
    uptimeTimeoutMs: readInteger(env, 'UPTIME_TIMEOUT_MS', DEFAULT_UPTIME_TIMEOUT_MS, 1),
    jobMissedGraceMinutes: readInteger(env, 'JOB_MISSED_GRACE_MINUTES', DEFAULT_JOB_MISSED_GRACE_MINUTES, 0),
    liveLatencyWindowMinutes: readInteger(env, 'LIVE_LATENCY_WINDOW_MINUTES', DEFAULT_LIVE_LATENCY_WINDOW_MINUTES, 1),
    liveLatencyMinSamples: readInteger(env, 'LIVE_LATENCY_MIN_SAMPLES', DEFAULT_LIVE_LATENCY_MIN_SAMPLES, 1),
    logRetentionDays: readInteger(env, 'LOG_RETENTION_DAYS', DEFAULT_LOG_RETENTION_DAYS, 1),
    laneDir: join(base, lane ?? 'default'),
  };
}
