/**
 * The alert route (EP-37-S4, S5, S6, S10; answered: every alert goes to the developer by email,
 * at any hour, to ALERT_EMAIL through the EP-11 email sender; the owner also gets an in-app notice
 * for a failed edit-token send and for missed 9 am wishes).
 *
 * raise(input):
 *   1. in one transaction, the alert is recorded in ops_alerts (grouped by its key, alert-store)
 *      and, when it is new and asks for it, the shop's owners get an `ops_alert` notice (EP-11
 *      createNotifications, source `alert:<code>`);
 *   2. after the commit a new alert is emailed: subject `[JGD alert] <severity> <kind> <subject>`,
 *      body with the UTC and Asia/Kolkata time, message, ref, error code and count; then its
 *      last_sent_at and send_count are set. A grouped repeat is not emailed.
 *   When the database cannot be reached the alert is still emailed, without a code (S4 AC5).
 *   With ALERT_EMAIL unset one warning line is logged and nothing is emailed.
 * resend(alert): the reminder email of an unacknowledged high alert (S10 AC4); with ALERT_EMAIL
 *   unset resendDueAlerts skips it, so an alert that was never emailed is not retried every pass.
 * recover(...): resolves an alert and emails the recovery notice (S4 AC4).
 *
 * Every text is redacted (redactErrorText, then the shared log redaction): no phone, address,
 * token, link or message text reaches the alert, the email or the log. The route never throws to
 * its caller: a failure is logged.
 */
import { type AlertSeverity, addShopDays, formatShopTime, redactLogValue, sendMessageKind, shopDate, shopDateTime } from '@goldsmith/shared';
import type pg from 'pg';
import { maskEmail } from '../../auth/mask.js';
import { loadShopContext, type ShopContext } from '../../db/shop-context.js';
import type { JobFailure } from '../../jobs/scheduler.js';
import { redactErrorText } from '../../jobs/redact-error-text.js';
import type { EmailSender } from '../../notifications/email-sender.js';
import { createNotifications } from '../../notifications/notification-store.js';
import type { DeliveryFailure } from '../../notifications/notify-deliver.js';
import { runInTransaction } from '../../pipeline/operation-transaction.js';
import type { Clock } from '../../pipeline/server-clock.js';
import type { Logger } from '../logger.js';
import { type Alert, type AlertInput, alertsDueForResend, markAlertSent, recordAlert, resolveAlert } from './alert-store.js';

export const OPS_ALERT_NOTICE = 'ops_alert';
const MIN = 60_000;

export interface AlertRouteOptions {
  pool: pg.Pool;
  email: EmailSender;
  /** ALERT_EMAIL; unset = alerts are stored and logged but not emailed. */
  alertEmail?: string;
  logger: Logger;
  clock: Clock;
  /** ALERT_GROUP_MINUTES: the grouping window when an alert names none. */
  groupMinutes: number;
  /** Named in the email (APP_ENV). */
  environment?: string;
}

export interface RaiseResult {
  /** The alert's code; null when the database could not record it. */
  code: string | null;
  /** False when it joined an open alert of its group. */
  created: boolean;
  emailed: boolean;
}

export interface RecoveryInput {
  shopId?: string;
  /** The alert to resolve; null when it was never recorded. */
  code: string | null;
  subject: string;
  message: string;
}

export interface AlertRoute {
  /** False when ALERT_EMAIL is unset: nothing can be emailed, so nothing is resent. */
  readonly emails: boolean;
  raise(input: AlertInput): Promise<RaiseResult>;
  resend(shopId: string, alert: Alert): Promise<boolean>;
  recover(input: RecoveryInput): Promise<{ resolved: boolean; emailed: boolean }>;
}

/** Redacted, length-capped alert text. */
export function alertText(text: string): string {
  return redactLogValue(redactErrorText(text)) as string;
}

const cleanInput = (input: AlertInput): AlertInput => ({
  ...input,
  subject: alertText(input.subject),
  message: alertText(input.message),
  // An error code is a short plain token (errorCodeOf), often six digits, which the job-text
  // redaction would hide; it gets the shared log redaction only.
  errorCode: input.errorCode == null ? null : (redactLogValue(input.errorCode) as string),
  ref: input.ref == null ? null : alertText(input.ref),
  groupKey: alertText(input.groupKey),
});

/** "2026-11-21T03:30:00.000Z UTC (2026-11-21 09:00 Asia/Kolkata)". */
export function alertTime(at: Date): string {
  const ist = formatShopTime(at.getTime());
  return `${at.toISOString()} UTC (${ist.slice(0, 10)} ${ist.slice(11, 16)} Asia/Kolkata)`;
}

/** The UTC moment the Asia/Kolkata day containing `at` ends. */
export const endOfShopDay = (at: Date): Date => new Date(shopDateTime(addShopDays(shopDate(at.getTime()), 1), 0, 0));

/** The installation's shop (the first one), or null when there is none yet. */
export async function installationShopId(client: pg.Pool | pg.PoolClient): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>('select id from shops order by created_at, id limit 1');
  return rows[0]?.id ?? null;
}

export function createAlertRoute(options: AlertRouteOptions): AlertRoute {
  const { pool, email, alertEmail, logger, clock, groupMinutes } = options;
  const line = (operation: string, outcome: 'ok' | 'error', detail: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    logger.line({ service: 'alerts', operation, outcome, detail, ...extra });

  async function sendEmail(subject: string, body: string[]): Promise<boolean> {
    if (!alertEmail) {
      line('email', 'error', { subject }, { level: 'warn', code: 'alert_email_unset' });
      return false;
    }
    try {
      await email.send({ to: alertEmail, toMasked: maskEmail(alertEmail), subject, text: body.join('\n') });
      return true;
    } catch (err) {
      line('email', 'error', { subject, error: redactErrorText(err) });
      return false;
    }
  }

  function emailOf(a: AlertInput, extra: { code: string | null; count: number; at: Date; firstAt: Date; reminder?: number }) {
    const subject = `[JGD alert] ${a.severity} ${a.kind} ${a.subject}${extra.reminder ? ' (reminder)' : ''}`;
    const body = [
      a.subject,
      '',
      `Kind: ${a.kind}`,
      `Severity: ${a.severity}`,
      ...(options.environment ? [`Environment: ${options.environment}`] : []),
      `Time: ${alertTime(extra.at)}`,
      ...(extra.firstAt.getTime() !== extra.at.getTime() ? [`First seen: ${alertTime(extra.firstAt)}`] : []),
      `Message: ${a.message}`,
      ...(a.ref ? [`Ref: ${a.ref}`] : []),
      ...(a.errorCode ? [`Error code: ${a.errorCode}`] : []),
      `Count: ${extra.count}`,
      extra.code
        ? `Alert: ${extra.code}. Acknowledge with: npm run alerts:ack -- ${extra.code} --by <your name>`
        : 'Alert: not recorded (the database could not be reached).',
    ];
    return { subject, body };
  }

  async function shopOf(shopId: string | undefined): Promise<ShopContext | null> {
    const id = shopId ?? (await installationShopId(pool));
    return id === null ? null : loadShopContext(pool, id);
  }

  return {
    emails: Boolean(alertEmail),
    async raise(raw) {
      const input = cleanInput(raw);
      const now = clock.now();
      const groupUntil = input.groupUntil ?? new Date(now.getTime() + groupMinutes * MIN);
      let recorded: { alert: Alert; created: boolean } | null = null;
      let shop: ShopContext | null = null;
      try {
        shop = await shopOf(input.shopId);
        if (shop) {
          const s = shop;
          recorded = await runInTransaction(
            pool,
            async (tx) => {
              const r = await recordAlert(tx.client, s, { ...input, groupUntil }, now);
              if (r.created && input.notifyOwner) {
                const owners = await tx.client.query<{ id: string }>(
                  "select id from users where shop_id = $1 and role = 'owner' and status = 'active'",
                  [s.shopId],
                );
                await createNotifications(tx, s, {
                  sourceKey: `alert:${r.alert.code}`,
                  sourceEventName: 'Operational alert',
                  kind: OPS_ALERT_NOTICE,
                  entityType: null,
                  entityId: null,
                  variables: { subject: input.subject, message: input.message },
                  recipients: owners.rows.map((o) => o.id),
                  at: now,
                });
              }
              return r;
            },
            (message, err) => logger.error(message, err),
          );
        }
      } catch (err) {
        line('raise', 'error', { kind: input.kind, error: redactErrorText(err) });
      }
      if (recorded && !recorded.created) {
        line('raise', 'ok', { code: recorded.alert.code, kind: input.kind, count: recorded.alert.count, grouped: true });
        return { code: recorded.alert.code, created: false, emailed: false };
      }
      const code = recorded?.alert.code ?? null;
      const mail = emailOf(input, { code, count: 1, at: now, firstAt: recorded?.alert.firstAt ?? input.firstAt ?? now });
      const emailed = await sendEmail(mail.subject, mail.body);
      if (emailed && code && shop) {
        try {
          await markAlertSent(pool, shop, code, clock.now());
        } catch (err) {
          line('raise', 'error', { code, error: redactErrorText(err) });
        }
      }
      line('raise', 'ok', { code, kind: input.kind, severity: input.severity, emailed });
      return { code, created: true, emailed };
    },

    async resend(shopId, alert) {
      const input: AlertInput = {
        kind: alert.kind as AlertInput['kind'],
        subject: alert.subject,
        severity: alert.severity,
        message: alert.message,
        errorCode: alert.errorCode,
        ref: alert.ref,
        groupKey: alert.groupKey,
      };
      const mail = emailOf(input, { code: alert.code, count: alert.count, at: alert.lastAt, firstAt: alert.firstAt, reminder: alert.sendCount + 1 });
      const emailed = await sendEmail(mail.subject, mail.body);
      if (emailed) {
        try {
          await markAlertSent(pool, { shopId }, alert.code, clock.now());
        } catch (err) {
          line('resend', 'error', { code: alert.code, error: redactErrorText(err) });
        }
      }
      line('resend', emailed ? 'ok' : 'error', { code: alert.code, emailed });
      return emailed;
    },

    async recover(raw) {
      const now = clock.now();
      const subject = alertText(raw.subject);
      const message = alertText(raw.message);
      let resolved = false;
      if (raw.code) {
        try {
          const shop = await shopOf(raw.shopId);
          if (shop) resolved = await resolveAlert(pool, shop, raw.code, now);
        } catch (err) {
          line('recover', 'error', { code: raw.code, error: redactErrorText(err) });
        }
      }
      const emailed = await sendEmail(`[JGD alert] resolved ${subject}`, [
        subject,
        '',
        `Time: ${alertTime(now)}`,
        `Message: ${message}`,
        ...(raw.code ? [`Alert: ${raw.code} ${resolved ? 'is marked resolved' : 'could not be marked resolved'}.`] : []),
      ]);
      line('recover', 'ok', { code: raw.code, resolved, emailed });
      return { resolved, emailed };
    },
  };
}

/** Email again every open high alert not acknowledged within `minutes` (EP-37-S10 AC4); returns the codes sent. */
export async function resendDueAlerts(
  pool: pg.Pool,
  route: AlertRoute,
  now: Date,
  minutes: number,
  shopIds?: readonly string[],
): Promise<string[]> {
  if (!route.emails) return [];
  const ids = shopIds ?? (await pool.query<{ id: string }>('select id from shops order by created_at, id')).rows.map((r) => r.id);
  const sent: string[] = [];
  for (const shopId of ids) {
    for (const alert of await alertsDueForResend(pool, { shopId }, now, minutes)) {
      if (await route.resend(shopId, alert)) sent.push(alert.code);
    }
  }
  return sent;
}

// The alert of each producer. Each names what failed and never the recipient, text or variables.

/** A whatsapp or email notice that failed after its last retry (EP-37-S5). */
export function sendFailedAlert(failure: DeliveryFailure): AlertInput {
  const messageKind = sendMessageKind(failure.kind);
  const severity: AlertSeverity = messageKind === 'edit token' ? 'high' : 'normal';
  return {
    shopId: failure.shopId,
    kind: 'send_failed',
    subject: `${messageKind} send failed`,
    severity,
    message: `A ${failure.channel} ${messageKind} message (${failure.notificationId}, template ${failure.templateRef ?? failure.kind}) failed after its last retry: ${failure.error}`,
    errorCode: failure.errorCode,
    ref: failure.notificationId,
    groupKey: `send_failed:${messageKind}:${failure.errorCode}`,
    notifyOwner: messageKind === 'edit token',
  };
}

export interface AccountEmailFailure {
  shopId: string;
  /** The notification's code. */
  notificationId: string;
  kind: 'activation' | 'reset';
  error: string;
  errorCode: string;
}

/** An activation or reset email that could not be sent (EP-11-S12 AC6, FU-048). */
export function emailFailedAlert(failure: AccountEmailFailure): AlertInput {
  return {
    shopId: failure.shopId,
    kind: 'email_failed',
    subject: `${failure.kind} email failed`,
    severity: 'normal',
    message: `An account ${failure.kind} email (${failure.notificationId}) could not be sent: ${failure.error}. The user needs a new link.`,
    errorCode: failure.errorCode,
    ref: failure.notificationId,
    groupKey: `email_failed:${failure.kind}:${failure.errorCode}`,
  };
}

/**
 * A job run that failed on its last attempt (EP-37-S6 AC1). A daily job's failures are one alert
 * per Asia/Kolkata day (AC4); other jobs group by job and error for the route's window.
 */
export function jobFailedAlert(failure: JobFailure, now: Date, options: { daily: boolean }): AlertInput {
  return {
    shopId: failure.shopId,
    kind: 'job_failed',
    subject: `${failure.jobName} failed`,
    severity: 'normal',
    message: `Job ${failure.jobName} run ${failure.runCode} failed after ${failure.attempts} attempt${failure.attempts === 1 ? '' : 's'}: ${failure.errorText}`,
    ref: failure.runCode,
    ...(options.daily
      ? { groupKey: `job_failed:${failure.jobName}:${shopDate(now.getTime())}`, groupUntil: endOfShopDay(now) }
      : { groupKey: `job_failed:${failure.jobName}:${failure.errorText.slice(0, 200)}` }),
  };
}
