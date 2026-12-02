/**
 * Delivery of a whatsapp or email notification (EP-11-S12, S13, S14): the delayed job
 * 'notify-deliver', one occurrence per row (run key: the notification id), scheduled with the row
 * and keyed 'notify:<code>', so two workers or a retry racing a late attempt send once (S12 AC5,
 * S14 AC4). It acts only on a row still queued. The address or phone is read from the user record
 * at send time and never stored.
 *
 *   - success: status sent, sent_at, attempts and the provider's message id, committed in a
 *     transaction of its own at once, so a retry that took the run over (an expired lease) finds the
 *     row sent and sends nothing (S14 AC4), even though this attempt's job transaction rolls back;
 *   - a send error: attempts and the redacted error are recorded in a transaction of their own
 *     (they survive the job's rollback), the row stays queued and the error is rethrown, so the
 *     scheduler retries after EP-10's backoff (30 s, doubling). On the last attempt the row is
 *     marked failed, which is final, and handed to reportDeliveryFailure with the notification
 *     id, kind, template reference, channel, error and error code only: no phone, address or
 *     message text (S14 AC2). EP-37 raises the send_failed alert from it (EP-37-S5). The app row
 *     of the same event is untouched (S14 AC3).
 *
 * Each send writes one log line (EP-37-S1 AC2): service whatsapp or email, operation send, the
 * notification code and template reference, the outcome and duration, under the request id the
 * run carries. No address, phone or message text is in it.
 */
import {
  type NoticeGroup,
  type NotificationChannel,
  renderTemplate,
  type TemplateVariables,
  templateVariables,
} from '@goldsmith/shared';
import type pg from 'pg';
import { maskEmail } from '../auth/mask.js';
import { withTransaction } from '../db/transaction.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import { redactErrorText } from '../jobs/redact-error-text.js';
import { errorCodeOf } from '../observability/alerts/error-code.js';
import { defaultLogger, type Logger, type LogOutcome } from '../observability/logger.js';
import type { EmailSender } from './email-sender.js';
import { NOTIFY_DELIVER_JOB, NOTIFY_DELIVER_MAX_ATTEMPTS, renderNotice } from './notification-store.js';
import type { WhatsAppSender } from './whatsapp-sender.js';

/** What a final failure hands to alerting (EP-37-S5: the send_failed alert). */
export interface DeliveryFailure {
  shopId: string;
  /** The notification's code, e.g. NT-2026-00042. */
  notificationId: string;
  /** The notification kind (its template), e.g. parcel_mismatch; names the message kind. */
  kind: string;
  /** The WhatsApp template name, or null (email notices have none). */
  templateRef: string | null;
  channel: NotificationChannel;
  error: string;
  /** The provider's or transport's error code, or send_error (errorCodeOf). */
  errorCode: string;
}

export interface NotifyDeliverDeps {
  pool: pg.Pool;
  email: EmailSender;
  whatsapp: WhatsAppSender;
  reportDeliveryFailure?: (failure: DeliveryFailure) => void | Promise<void>;
  log?: (message: string, detail?: unknown) => void;
  /** One structured line per send (EP-37-S1); defaults to stdout. */
  logger?: Logger;
}

interface DeliveryRow {
  id: string;
  code: string;
  recipient_user_id: string;
  channel: NotificationChannel;
  status: string;
  kind: string;
  notice_group: NoticeGroup;
  variables: TemplateVariables;
  email: string;
  phone_e164: string | null;
  t_subject: string | null;
  t_text: string;
  t_body: string | null;
  t_ref: string | null;
}

export function notifyDeliverJob(deps: NotifyDeliverDeps): JobDefinition {
  const log = deps.log ?? ((message: string, detail?: unknown) => console.error(message, detail ?? ''));
  const logger = deps.logger ?? defaultLogger;
  const report =
    deps.reportDeliveryFailure ??
    ((f: DeliveryFailure) => log('[notify] delivery failed for good', { notificationId: f.notificationId, channel: f.channel, error: f.error }));
  return {
    name: NOTIFY_DELIVER_JOB,
    label: 'notification delivery',
    schedule: { kind: 'delay' },
    maxAttempts: NOTIFY_DELIVER_MAX_ATTEMPTS,
    async handler(tx, ctx) {
      const notificationId = typeof ctx.payload.notificationId === 'string' ? ctx.payload.notificationId : null;
      if (notificationId === null) return;
      // No row lock: a failed attempt records itself in another transaction (see above).
      const { rows } = await tx.client.query<DeliveryRow>(
        `select n.id, n.code, n.recipient_user_id, n.channel, n.status, n.kind, n.notice_group, n.variables, u.email, u.phone_e164,
                t.subject as t_subject, t.text as t_text, t.body as t_body, t.whatsapp_template_ref as t_ref
           from notifications n
           join users u on u.shop_id = n.shop_id and u.id = n.recipient_user_id
           join notification_templates t on t.shop_id = n.shop_id and t.id = n.template_id
          where n.shop_id = $1 and n.id = $2`,
        [ctx.shop.shopId, notificationId],
      );
      const row = rows[0];
      if (row?.status !== 'queued' || row.channel === 'app') return;
      const template = {
        id: '',
        kind: row.kind,
        group: row.notice_group,
        subject: row.t_subject,
        text: row.t_text,
        body: row.t_body,
        whatsappRef: row.t_ref,
      };
      const sendStarted = performance.now();
      const sendLine = (outcome: LogOutcome): void =>
        logger.line({
          service: row.channel,
          operation: 'send',
          outcome,
          durationMs: Math.round(performance.now() - sendStarted),
          detail: { notificationId: row.code, templateRef: row.t_ref },
        });
      let providerMessageId: string | null;
      try {
        if (row.channel === 'email') {
          const plain = renderNotice(template, row.variables);
          const html = renderNotice(template, row.variables, { html: true });
          const sent = await deps.email.send({
            to: row.email,
            toMasked: maskEmail(row.email),
            subject: plain.subject,
            text: [plain.text, plain.body].filter((l) => l !== null).join('\n'),
            html: [html.text, html.body].filter((l) => l !== null).map((l) => `<p>${l}</p>`).join(''),
          });
          providerMessageId = sent.providerMessageId;
        } else {
          if (row.phone_e164 === null || row.t_ref === null) throw new Error('The recipient has no WhatsApp number or the notice no template');
          const values = Object.fromEntries(Object.keys(row.variables).map((k) => [k, renderTemplate(`{${k}}`, row.variables)]));
          // Meta's {{1}}…{{n}}: each variable in order of first use in the text, then the body (EP-12).
          const params = templateVariables(`${row.t_text}\n${row.t_body ?? ''}`).map((k) => renderTemplate(`{${k}}`, row.variables));
          const sent = await deps.whatsapp.send({
            to: row.phone_e164,
            templateRef: row.t_ref,
            variables: values,
            text: renderNotice(template, row.variables).text,
            params,
            context: {
              shopId: ctx.shop.shopId,
              recipientUserId: row.recipient_user_id,
              notificationCode: row.code,
              idempotencyKey: `notify:${row.code}`,
              finalAttempt: ctx.attempt >= NOTIFY_DELIVER_MAX_ATTEMPTS,
            },
          });
          providerMessageId = sent.providerMessageId;
        }
      } catch (err) {
        sendLine('error');
        const error = redactErrorText(err);
        const final = ctx.attempt >= NOTIFY_DELIVER_MAX_ATTEMPTS;
        await withTransaction(deps.pool, (client) =>
          client.query(
            `update notifications set attempts = $3, last_error = $4, status = case when $5 then 'failed' else status end
              where shop_id = $1 and id = $2 and status = 'queued'`,
            [ctx.shop.shopId, row.id, ctx.attempt, error, final],
          ),
        );
        if (final) {
          try {
            await report({
              shopId: ctx.shop.shopId,
              notificationId: row.code,
              kind: row.kind,
              templateRef: row.t_ref,
              channel: row.channel,
              error,
              errorCode: errorCodeOf(err),
            });
          } catch (hookErr) {
            log('[notify] failure hook failed', hookErr instanceof Error ? hookErr.message : String(hookErr));
          }
        }
        throw new Error(`${row.channel} send failed: ${error}`);
      }
      sendLine('ok');
      await withTransaction(deps.pool, (client) =>
        client.query(
          `update notifications set status = 'sent', sent_at = $3, attempts = $4, provider_message_id = $5, last_error = null
            where shop_id = $1 and id = $2 and status = 'queued'`,
          [ctx.shop.shopId, row.id, ctx.now, ctx.attempt, providerMessageId],
        ),
      );
    },
  };
}
