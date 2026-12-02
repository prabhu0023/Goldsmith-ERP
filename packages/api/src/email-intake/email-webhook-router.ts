/**
 * The inbound email webhook (EP-29-S2). Amazon SES (Mumbai) stores each email for the shop inbox
 * in S3 and posts an SNS notification here. It has no user session: only SNS messages signed by
 * AWS for the configured topic are accepted. Mounted only when EMAIL_INTAKE_MODE=ses.
 *
 * `POST /api/email/inbound`, in order:
 *   1. rate-limit hook (operation `emailWebhook`, no user; EP-03-S11);
 *   2. the raw body (SNS posts JSON as text/plain), parsed and checked by verifySnsMessage.
 *      Unsigned, wrongly signed, another topic or a certificate off the SNS hosts -> 401
 *      unauthenticated and one log line with the reason, source address and time, never the body,
 *      subject or an email address (AC3);
 *   3. a SubscriptionConfirmation is confirmed through `confirmSubscription(SubscribeURL)` when
 *      the URL is on an SNS host, and answered 200;
 *   4. a `Received` notification must name the shop inbox among its recipients (any case), else
 *      403 and no job (AC4); its S3 action must name EMAIL_INTAKE_BUCKET, else validation;
 *   5. one `email-intake` job for the installation shop, keyed by SES's message id and due now,
 *      so a redelivered notification is one job; the payload holds the bucket, object key, SES id
 *      and SES receive time only. Answers 200 `{ ok: true }`; the job does the work.
 */
import express, { type Request, type Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { type InstallationShop, SHOP_NOT_SET_UP } from '../auth/installation-shop.js';
import { loadShopContext } from '../db/shop-context.js';
import { withTransaction } from '../db/transaction.js';
import { scheduleJob } from '../jobs/job-store.js';
import { ApiError, ForbiddenError, RateLimitedError, ValidationError } from '../pipeline/api-errors.js';
import type { RateLimiter } from '../pipeline/hooks.js';
import { clientAddressOf } from '../pipeline/operation-router.js';
import type { Clock } from '../pipeline/server-clock.js';
import { type FetchCert, isSnsUrl, verifySnsMessage } from './sns-verify.js';
export const EMAIL_WEBHOOK_PATH = '/api/email/inbound';
export const EMAIL_INTAKE_JOB = 'email-intake';
export const EMAIL_INTAKE_MAX_ATTEMPTS = 5;
export const SNS_SIGNATURE_REFUSED = 'The email notification signature is missing or wrong.';
export const OTHER_MAILBOX_REFUSED = 'This email was not sent to the shop inbox.';
export const OTHER_BUCKET_REFUSED = 'The email notification does not name the shop email bucket.';
/** The email-intake job's payload: where the raw email is and when SES received it. */
export interface EmailIntakePayload {
  bucket: string;
  key: string;
  sesMessageId: string;
  /** SES mail.timestamp (ISO 8601). */
  receivedAt: string;
  /** SES receipt verdict statuses ("PASS", "FAIL", …); null when SES sent none. */
  verdicts?: EmailVerdicts;
}
export interface EmailVerdicts {
  virus: string | null;
  spam: string | null;
  spf: string | null;
  dkim: string | null;
}
/** The configured SES intake: inbox, topic and bucket (EmailIntakeConfig without the region). */
export interface EmailWebhookSettings {
  inboxAddress: string;
  snsTopicArn: string;
  bucket: string;
}
/** The email webhook as createApp mounts it; given only in ses mode. */
export interface EmailIntakeAppDeps {
  settings: EmailWebhookSettings;
  fetchCert: FetchCert;
  /** Confirms an SNS subscription by visiting its SubscribeURL. */
  confirmSubscription: (url: string) => Promise<void>;
  /** Refused calls (reason, address, time); defaults to console.warn. */
  log?: (line: string) => void;
}
export interface EmailWebhookRouterDeps extends EmailIntakeAppDeps {
  pool?: pg.Pool;
  clock: Clock;
  rateLimiter: RateLimiter;
  installationShop: InstallationShop;
  maxBodyBytes: number;
  log: (line: string) => void;
}
/** An SES verdict (PASS, FAIL, GRAY, PROCESSING_FAILED, DISABLED); missing when SES sent none. */
const verdict = z.looseObject({ status: z.string() }).optional();
/** The fields of an SES `Received` notification this code reads; others pass through. */
const sesReceived = z.looseObject({
  notificationType: z.literal('Received'),
  mail: z.looseObject({ messageId: z.string().min(1), timestamp: z.iso.datetime({ offset: true }) }),
  receipt: z.looseObject({
    recipients: z.array(z.string()),
    virusVerdict: verdict,
    spamVerdict: verdict,
    spfVerdict: verdict,
    dkimVerdict: verdict,
    action: z.looseObject({ type: z.string(), bucketName: z.string().optional(), objectKey: z.string().optional() }),
  }),
});
export function createEmailWebhookRouter(deps: EmailWebhookRouterDeps): Router {
  const { pool, clock, rateLimiter, installationShop, maxBodyBytes, log, settings, fetchCert, confirmSubscription } = deps;
  const refuse = (req: Request, reason: string): void =>
    log(`[email] webhook refused: ${reason} from ${clientAddressOf(req)} at ${clock.now().toISOString()}`);
  const inbox = settings.inboxAddress.toLowerCase();
  const router = express.Router();
  router.post(EMAIL_WEBHOOK_PATH, express.raw({ type: () => true, limit: maxBodyBytes }), async (req, res, next) => {
    try {
      const limit = await rateLimiter({ operation: 'emailWebhook', userId: null, clientAddress: clientAddressOf(req) });
      if (!limit.allowed) throw new RateLimitedError();
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      let body: unknown;
      try {
        body = JSON.parse(raw.toString('utf8'));
      } catch {
        body = undefined;
      }
      const verified = await verifySnsMessage(body, { topicArn: settings.snsTopicArn, fetchCert });
      if (!verified.ok) {
        refuse(req, verified.reason);
        throw new ApiError('unauthenticated', SNS_SIGNATURE_REFUSED);
      }
      const sns = verified.message;
      if (sns.Type === 'SubscriptionConfirmation') {
        if (sns.SubscribeURL === undefined || !isSnsUrl(sns.SubscribeURL)) {
          refuse(req, 'subscribe URL not allowed');
          throw new ApiError('unauthenticated', SNS_SIGNATURE_REFUSED);
        }
        await confirmSubscription(sns.SubscribeURL);
        log(`[email] SNS subscription confirmed at ${clock.now().toISOString()}`);
        res.json({ ok: true });
        return;
      }
      let message: unknown;
      try {
        message = JSON.parse(sns.Message);
      } catch {
        throw new ValidationError('Message', 'The email notification is not valid JSON.');
      }
      // Only a received email makes work; any other SES notification is acknowledged.
      if ((message as { notificationType?: unknown } | null)?.notificationType !== 'Received') {
        res.json({ ok: true });
        return;
      }
      const parsed = sesReceived.safeParse(message);
      if (!parsed.success) throw new ValidationError('Message', 'The email notification is not an SES received email.');
      const { mail, receipt } = parsed.data;
      if (!receipt.recipients.some((r) => r.trim().toLowerCase() === inbox)) {
        refuse(req, 'not the shop inbox');
        throw new ForbiddenError(OTHER_MAILBOX_REFUSED);
      }
      const { action } = receipt;
      if (action.type !== 'S3' || action.bucketName !== settings.bucket || !action.objectKey) {
        throw new ValidationError('Message', OTHER_BUCKET_REFUSED);
      }
      if (!pool) throw new Error('No database is configured (DATABASE_URL is not set)');
      const payload: EmailIntakePayload = {
        bucket: action.bucketName,
        key: action.objectKey,
        sesMessageId: mail.messageId,
        receivedAt: mail.timestamp,
        verdicts: {
          virus: receipt.virusVerdict?.status ?? null,
          spam: receipt.spamVerdict?.status ?? null,
          spf: receipt.spfVerdict?.status ?? null,
          dkim: receipt.dkimVerdict?.status ?? null,
        },
      };
      await withTransaction(pool, async (client) => {
        const shopId = await installationShop(client);
        if (shopId === null) throw new Error(SHOP_NOT_SET_UP);
        const now = clock.now();
        await scheduleJob(client, await loadShopContext(client, shopId), {
          jobName: EMAIL_INTAKE_JOB,
          runKey: mail.messageId,
          dueAt: now,
          maxAttempts: EMAIL_INTAKE_MAX_ATTEMPTS,
          now,
          payload: { ...payload },
        });
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  return router;
}
