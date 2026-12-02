import type pg from 'pg';
import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { auditGrantProblems } from './db/app-role.js';
import { createPool } from './db/connection.js';
import { fileRetentionJob } from './files/file-retention.js';
import type { FilesDeps } from './files/files-router.js';
import { storageFromConfig } from './files/storage-config.js';
import { productionJobs } from './jobs/production-jobs.js';
import { createLiveChannel, type LiveChannel } from './live/live-channel.js';
import { createScheduler, type Scheduler } from './jobs/scheduler.js';
import { disabledEmailSender, type EmailSender, gmailEmailSender, StubEmailSender } from './notifications/email-sender.js';
import { createNotificationConsumer, type NotificationConsumer } from './notifications/event-consumer.js';
import { NOTIFY_DELIVER_JOB } from './notifications/notification-store.js';
import { notifyDeliverJob } from './notifications/notify-deliver.js';
import { disabledWhatsAppSender, StubWhatsAppSender } from './notifications/whatsapp-sender.js';
import { type AlertRoute, createAlertRoute, jobFailedAlert, sendFailedAlert } from './observability/alerts/alert-route.js';
import { defaultLogger } from './observability/logger.js';
import { OPS_RETENTION_JOB, opsRetentionJob } from './observability/ops-retention.js';
import { createRequestMetrics, REQUEST_METRICS_FLUSH_MS } from './observability/request-metrics.js';
import { systemClock } from './pipeline/server-clock.js';
import { sessionResolverFor } from './pipeline/session-resolver.js';

/**
 * The api must not be able to change audit entries (EP-06-S1, FU-001): staging and production
 * stop when its connection can; development warns (APP_DATABASE_URL unset uses DATABASE_URL).
 */
async function checkAuditGrants(config: ReturnType<typeof loadConfig>, pool: pg.Pool): Promise<void> {
  let problem: boolean;
  try {
    problem = await auditGrantProblems(pool);
  } catch (err) {
    console.error(`[api] could not check the audit grants: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  if (!problem) return;
  const message = 'the database connection can change audit entries; set APP_DATABASE_URL to the goldsmith_app role';
  if (config.appEnv === 'development') {
    console.warn(`[api] warning: ${message}`);
    return;
  }
  console.error(`[api] ${message}`);
  process.exit(1);
}

async function start(): Promise<void> {
  let config: ReturnType<typeof loadConfig>;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`[api] ${err.message}`);
      process.exit(1);
    }
    throw err;
  }

  let pool: pg.Pool | undefined;
  const databaseUrl = config.appDatabaseUrl ?? config.databaseUrl;
  if (databaseUrl) {
    pool = createPool(databaseUrl, 10, {
      connectTimeoutMs: config.databaseConnectTimeoutMs,
      queryTimeoutMs: config.databaseQueryTimeoutMs,
    });
    // An idle connection that drops is discarded by the pool; log it instead of crashing.
    pool.on('error', (err) => console.error(`[api] database connection error: ${err.message}`));
    void checkAuditGrants(config, pool);
  }
  const sessions = sessionResolverFor(config, pool, systemClock);

  // File storage (EP-09): off when STORAGE_BUCKET is unset; the bucket is created when missing.
  const storage = storageFromConfig(config);
  let files: FilesDeps | undefined;
  if (storage) {
    try {
      await storage.ensureBucket();
    } catch (err) {
      console.error(`[files] object storage is not reachable: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    }
    files = {
      storage,
      limits: { maxBytes: config.fileMaxBytes },
      linkSecret: config.sessionSecret,
      ttlSeconds: config.fileLinkTtlSeconds,
      log: console.log,
    };
    console.log(`[files] object storage bucket ${storage.bucket} ready`);
  }
  // Notice delivery (EP-11): email follows ACCOUNT_EMAIL_MODE; WhatsApp is a stub until EP-12,
  // and in production every WhatsApp send fails (and is reported) until then.
  const email: EmailSender =
    config.accountEmailMode === 'gmail' && config.gmail
      ? gmailEmailSender(config.gmail)
      : config.accountEmailMode === 'stub'
        ? new StubEmailSender()
        : disabledEmailSender;
  const whatsapp = config.appEnv === 'production' ? disabledWhatsAppSender : new StubWhatsAppSender();
  // Structured JSON log lines on stdout, one request id across api, jobs, notices and live (EP-37-S1).
  const logger = defaultLogger;
  // Alerts to the developer by email (ALERT_EMAIL) through the same sender, stored in ops_alerts (EP-37).
  const alerts: AlertRoute | undefined = pool
    ? createAlertRoute({
        pool,
        email,
        alertEmail: config.alertEmail,
        logger,
        clock: systemClock,
        groupMinutes: config.alertGroupMinutes,
        environment: config.appEnv,
      })
    : undefined;
  const reportDeliveryFailure = alerts && (async (f: Parameters<typeof sendFailedAlert>[0]) => void (await alerts.raise(sendFailedAlert(f))));
  // ops-retention keeps operational rows LOG_RETENTION_DAYS (EP-37-S11).
  const configuredJobs = productionJobs.map((j) =>
    j.name === OPS_RETENTION_JOB ? opsRetentionJob({ retentionDays: config.logRetentionDays, logger }) : j,
  );
  const baseJobs = pool ? [...configuredJobs, notifyDeliverJob({ pool, email, whatsapp, logger, reportDeliveryFailure })] : configuredJobs;
  // Retention (EP-09-S12) runs only when there is a store to remove files from.
  const jobs = storage
    ? [
        ...baseJobs,
        fileRetentionJob({
          storage,
          retention: { poDays: config.fileRetentionPoDays, standardDays: config.fileRetentionStandardDays },
          log: console.log,
        }),
      ]
    : baseJobs;
  let scheduler: Scheduler | undefined;
  // The live channel (EP-07): one per process, serving GET /api/live (Server-Sent Events, D3).
  const live: LiveChannel | undefined = pool
    ? createLiveChannel({ pool, sessions, clock: systemClock, appUrl: config.appUrl, log: console.error, logger })
    : undefined;
  // The notification consumer (EP-11): committed outbox rows to notifications.
  const notifications: NotificationConsumer | undefined = pool
    ? createNotificationConsumer({ pool, clock: systemClock, logger })
    : undefined;
  const dailyJobs = new Set(jobs.filter((j) => j.schedule.kind === 'daily').map((j) => j.name));
  // A failed run raises job_failed; notify-deliver's final failure is already a send alert (EP-37-S6).
  const onJobFailed = alerts
    ? async (f: Parameters<typeof jobFailedAlert>[0]) => {
        if (f.jobName !== NOTIFY_DELIVER_JOB) await alerts.raise(jobFailedAlert(f, systemClock.now(), { daily: dailyJobs.has(f.jobName) }));
      }
    : undefined;
  // Request counts per minute for ops:dashboard (EP-37-S9), written once a minute and on shutdown.
  const metrics = pool ? createRequestMetrics({ logger }) : undefined;
  const flushMetrics = async (): Promise<void> => {
    if (pool && metrics) await metrics.flush(pool);
  };
  const flushTimer = setInterval(() => void flushMetrics(), REQUEST_METRICS_FLUSH_MS).unref();
  const server = createApp(config, { pool, sessions, files, live, logger, alerts, metrics }).listen(config.port, () => {
    console.log(`[api] ready on http://localhost:${config.port} (APP_ENV=${config.appEnv})`);
    if (live) {
      live.start();
      console.log('[live] channel started (GET /api/live)');
    }
    if (notifications) {
      notifications.start();
      console.log('[notify] notification consumer started');
    }
    if (config.jobsEnabled && pool) {
      scheduler = createScheduler({ pool, clock: systemClock, jobs, pollMs: config.jobsPollIntervalMs, logger, onJobFailed });
      scheduler.start();
      console.log(`[jobs] scheduler started (poll ${config.jobsPollIntervalMs} ms)`);
    }
  });
  server.on('error', (err) => {
    console.error(`[api] could not start: ${err.message}`);
    process.exit(1);
  });

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.log(`[api] ${signal}: stopping`);
    // Open streams would keep server.close waiting: end them first.
    await live?.stop();
    await notifications?.stop();
    await scheduler?.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    clearInterval(flushTimer);
    await flushMetrics();
    await pool?.end();
    process.exit(0);
  };
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      shutdown(signal).catch((err: unknown) => {
        console.error(`[api] shutdown failed: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      });
    });
  }
}

start().catch((err: unknown) => {
  console.error(`[api] could not start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
