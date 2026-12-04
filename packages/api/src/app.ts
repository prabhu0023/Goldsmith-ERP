import {
  type Contract,
  computeCeiling,
  contract as sharedContract,
  OPERATION_AUDIT_KINDS,
  type Scale,
} from '@goldsmith/shared';
import express, { type ErrorRequestHandler, type Express } from 'express';
import type pg from 'pg';
import { createAccountMailer, StubMailer } from './auth/account-mail.js';
import { type AuthDeps, createAuthRouter } from './auth/auth-router.js';
import { createDevMailboxRouter } from './auth/dev-mailbox.js';
import { installationShop } from './auth/installation-shop.js';
import { passwordHasher } from './auth/password-hash.js';
import { matrixPermissionCheck } from './auth/permission-check.js';
import type { Config } from './config.js';
import { createEmailWebhookRouter, type EmailIntakeAppDeps } from './email-intake/email-webhook-router.js';
import { disabledEditTokenSender, type EditTokenSender } from './edits/index.js';
import { createFileHandlers } from './files/file-handlers.js';
import { createFilesRouter, type FilesDeps } from './files/files-router.js';
import { checkDatabase, withTimeout } from './health-check.js';
import { createDevEmitRouter } from './live/dev-emit-router.js';
import type { LiveChannel } from './live/live-channel.js';
import { ApiError, type ErrorLog, RateLimitedError, toErrorResponse } from './pipeline/api-errors.js';
import { allowAllRateLimiter, type PermissionCheck, type RateLimiter } from './pipeline/hooks.js';
import { clientAddressOf, createOperationRouter } from './pipeline/operation-router.js';
import { type AuditKindMap, createOperationRegistry, type HandlerMap } from './pipeline/registry.js';
import { type Clock, systemClock } from './pipeline/server-clock.js';
import { noSessionResolver, type SessionResolver } from './pipeline/session-resolver.js';
import { createServiceHandlers } from './services/index.js';
import { createDevStockRouter } from './stock/dev-stock-router.js';
import { recordingAccountMailer } from './notifications/account-email-record.js';
import { type AlertRoute, emailFailedAlert } from './observability/alerts/alert-route.js';
import { createErrorReporter } from './observability/error-reporter.js';
import { defaultLogger, type Logger } from './observability/logger.js';
import { contextOf, runInRequestContext } from './observability/request-context.js';
import { requestLogger } from './observability/request-logger.js';
import type { RequestMetrics } from './observability/request-metrics.js';
import type { WhatsAppAppDeps } from './whatsapp/index.js';
import { createWhatsAppWebhookRouter } from './whatsapp/webhook-router.js';
import { createPublicShowcaseRouter } from './broadcast/public-showcase-router.js';

/** One 0.0001 g scale; one weighing on it has a ceiling of half a step = 5 units. */
const PROBE_SCALE: Scale = { id: 'probe', name: 'Probe scale', readabilityG: 0.0001, capacityG: 1 };

/** True when the shared domain rules load and answer as expected. */
export function sharedRulesOk(): boolean {
  return computeCeiling([{ scaleId: PROBE_SCALE.id }], [PROBE_SCALE]).ceilingU === 5;
}

export interface AppDeps {
  /** Unset when DATABASE_URL is not configured: health reports the database down, operations fail. */
  pool?: pg.Pool;
  sessions: SessionResolver;
  clock: Clock;
  rateLimiter: RateLimiter;
  permissions: PermissionCheck;
  contract: Contract;
  handlers: HandlerMap;
  /**
   * The audit kinds of each state-changing operation (EP-06-S2 AC4). Defaults to the shared
   * OPERATION_AUDIT_KINDS when `contract` is the shared one (not given); a test contract is not
   * wrapped unless the test passes its own map.
   */
  auditKinds: AuditKindMap;
  /** Server-side log for unexpected errors; never sent to the caller. Defaults to error reports on `logger`. */
  log: ErrorLog;
  /** Structured log lines (EP-37-S1); defaults to JSON lines on stdout. */
  logger: Logger;
  /** How long Read Health waits for the database before reporting it down. */
  healthTimeoutMs: number;
  /** Sign-in (EP-04); unset fields default from config. */
  auth: Partial<AuthDeps>;
  /** File upload and signed links (EP-09); unset when object storage is not configured. */
  files?: FilesDeps;
  /** The live channel (EP-07); its stream is served only when given. */
  live: Pick<LiveChannel, 'router'>;
  /** The alert route (EP-37): a failed account email raises email_failed. */
  alerts?: AlertRoute;
  /** Per-minute request counts for ops:dashboard (EP-37-S9); unset = not counted. */
  metrics?: RequestMetrics;
  /** WhatsApp (EP-12): the provider for templates and the /health whatsapp key, and the webhook. */
  whatsapp: WhatsAppAppDeps;
  /** The SES email webhook (EP-29-S2); given only when EMAIL_INTAKE_MODE=ses. */
  emailIntake?: EmailIntakeAppDeps;
  /** How edit tokens reach the owner (EP-25-S5); unset = every send fails. */
  editTokens?: EditTokenSender;
}

/** The sign-in dependencies from config, with `overrides` on top. */
function authDepsFor(config: Config, overrides: Partial<AuthDeps> = {}): AuthDeps {
  return {
    installationShop,
    passwords: passwordHasher,
    mailer: overrides.mailer ?? createAccountMailer(config),
    limits: config.authLimits,
    idleMinutes: config.sessionIdleMinutes,
    appUrl: config.appUrl,
    secureCookies: config.appEnv !== 'development',
    phoneSecret: config.sessionSecret,
    ...overrides,
  };
}

export function createApp(config: Config, deps: Partial<AppDeps> = {}): Express {
  const {
    pool,
    sessions = noSessionResolver,
    clock = systemClock,
    rateLimiter = allowAllRateLimiter,
    permissions = matrixPermissionCheck,
    contract = sharedContract,
    logger = defaultLogger,
    log = createErrorReporter({ logger, release: config.releaseVersion }),
    healthTimeoutMs = 2000,
  } = deps;
  const configured = authDepsFor(config, deps.auth);
  // Account emails mark their notification row sent or failed (EP-11-S12 AC6); a failure raises an alert (EP-37).
  const { alerts } = deps;
  const onEmailFailed = alerts && (async (f: Parameters<typeof emailFailedAlert>[0]) => void (await alerts.raise(emailFailedAlert(f))));
  const auth = pool ? { ...configured, mailer: recordingAccountMailer(pool, configured.mailer, clock, onEmailFailed) } : configured;
  const handlers = deps.handlers ?? {
    ...createServiceHandlers({
      mailer: auth.mailer,
      appUrl: auth.appUrl,
      log,
      logger,
      release: config.releaseVersion,
      accessReviewIntervalDays: config.accessReviewIntervalDays,
      whatsappProvider: deps.whatsapp?.provider,
      pool,
      editTokenSecret: config.sessionSecret,
      showcaseLinkSecret: config.sessionSecret,
      editTokenLimits: config.editTokenLimits,
      editTokenSender: deps.editTokens ?? disabledEditTokenSender,
    }),
    // The file operations (EP-09) are served only when object storage is configured.
    ...(deps.files ? createFileHandlers(deps.files) : {}),
  };
  // Throws at startup for a handler the contract does not declare (EP-03-S1).
  const auditKinds = deps.auditKinds ?? (deps.contract ? undefined : OPERATION_AUDIT_KINDS);
  const registry = createOperationRegistry(contract, handlers, { auditKinds });

  const app = express();
  app.disable('x-powered-by');
  // One log line per request, with its request id (EP-37-S1); first, so every route is covered.
  app.use(requestLogger({ logger, metrics: deps.metrics }));

  // Read Health (EP-03-S10): the only call that needs no session; the rate-limit hook still applies.
  app.get('/health', async (req, res, next) => {
    try {
      const session = await withTimeout(sessions.resolve(req), healthTimeoutMs, null);
      const limit = await rateLimiter({
        operation: 'readHealth',
        userId: session?.userId ?? null,
        clientAddress: clientAddressOf(req),
      });
      if (!limit.allowed) throw new RateLimitedError(limit.retryAfterSeconds);
      const database = await checkDatabase(pool, healthTimeoutMs);
      const shared = sharedRulesOk();
      const ok = database === 'up' && shared;
      // The WhatsApp provider is reported, never a credential, and does not decide the status (EP-12-S1 AC4).
      const provider = deps.whatsapp?.provider;
      const whatsapp = provider ? await withTimeout(provider.ping(), healthTimeoutMs, 'down' as const) : undefined;
      res.status(ok ? 200 : 503).json({
        status: ok ? 'ok' : 'error',
        service: 'api',
        env: config.appEnv,
        api: 'up',
        database,
        shared: shared ? 'ok' : 'error',
        ...(whatsapp ? { whatsapp } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  // The account-email stub's mailbox (EP-04-S4), never in production.
  if (configured.mailer instanceof StubMailer && config.appEnv !== 'production') {
    app.use(createDevMailboxRouter(configured.mailer));
  }
  if (deps.live) app.use(deps.live.router);
  // The live test-event stub (EP-07-S12), never in production.
  if (config.appEnv !== 'production') {
    app.use(createDevEmitRouter({ pool, sessions, clock, log, maxBodyBytes: config.maxBodyBytes }));
    // The stock test route (EP-22 two-browser check), never in production.
    app.use(createDevStockRouter({ pool, sessions, clock, log, maxBodyBytes: config.maxBodyBytes }));
  }
  app.use(createAuthRouter({ pool, sessions, clock, rateLimiter, log, maxBodyBytes: config.maxBodyBytes, auth }));
  app.use(
    createOperationRouter({
      pool,
      sessions,
      clock,
      rateLimiter,
      permissions,
      registry,
      log,
      maxBodyBytes: config.maxBodyBytes,
      idempotencyRetentionHours: config.idempotencyRetentionHours,
    }),
  );

  if (deps.files) {
    app.use(
      createFilesRouter({
        pool,
        sessions,
        clock,
        rateLimiter,
        errorLog: log,
        files: deps.files,
        idempotencyRetentionHours: config.idempotencyRetentionHours,
        installationShop: auth.installationShop,
      }),
    );
  }
  // The inbound WhatsApp webhook (EP-12-S6): signed by Meta, no session; whatsapp mode only.
  const webhook = deps.whatsapp?.webhook;
  if (webhook) {
    app.use(
      createWhatsAppWebhookRouter({
        pool,
        clock,
        rateLimiter,
        appSecret: webhook.appSecret,
        verifyToken: webhook.verifyToken,
        installationShop: auth.installationShop,
        maxBodyBytes: config.maxBodyBytes,
        log: webhook.log ?? console.warn,
      }),
    );
  }
  // The public showcase page's read (EP-34-S14b): no session, the link token is the capability.
  app.use(
    createPublicShowcaseRouter({
      pool,
      clock,
      rateLimiter,
      installationShop: auth.installationShop,
      maxBodyBytes: config.maxBodyBytes,
      files: deps.files,
    }),
  );
  // The inbound email webhook (EP-29-S2): SNS-signed, no session; ses mode only.
  const emailIntake = deps.emailIntake;
  if (emailIntake) {
    app.use(
      createEmailWebhookRouter({
        ...emailIntake,
        pool,
        clock,
        rateLimiter,
        installationShop: auth.installationShop,
        maxBodyBytes: config.maxBodyBytes,
        log: emailIntake.log ?? console.warn,
      }),
    );
  }
  app.use((_req, _res, next) => next(new ApiError('not_found', 'Nothing is here.')));

  const sendError: ErrorRequestHandler = (err, _req, res, _next) => {
    const { status, body, headers } = runInRequestContext(res, () => toErrorResponse(err, log));
    contextOf(res).errorCode = body.code;
    if (headers) res.set(headers);
    res.status(status).json(body);
  };
  app.use(sendError);

  return app;
}
