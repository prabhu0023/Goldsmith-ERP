/**
 * The one inbound WhatsApp webhook (EP-12-S6). It has no user session: only calls signed by Meta
 * with the app secret are accepted.
 *
 * `GET /api/whatsapp/webhook` is Meta's subscription check. It answers `hub.challenge` as text
 * only when `hub.mode=subscribe` and `hub.verify_token` equals WHATSAPP_VERIFY_TOKEN; any other
 * token gets 403 (AC4).
 *
 * `POST /api/whatsapp/webhook`, in order:
 *   1. rate-limit hook (operation `whatsappWebhook`, no user; EP-03-S11);
 *   2. the raw bytes' X-Hub-Signature-256 (`sha256=` HMAC-SHA256 with WHATSAPP_APP_SECRET),
 *      compared in constant time before the body is parsed or stored. Missing or wrong -> 401
 *      unauthenticated and one log line with the time, source address and reason, never the body
 *      or a phone (AC2, AC3, AC5);
 *   3. JSON parse and the schema of webhook-payload.ts (`validation` on a bad shape);
 *   4. one `whatsapp-webhook` job for the installation shop, keyed by the body's SHA-256 and due
 *      now, so a redelivered body is one job; answers 200 `{ ok: true }` at once and the job does
 *      the work (AC1).
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import express, { type Request, type Router } from 'express';
import type pg from 'pg';
import { type InstallationShop, SHOP_NOT_SET_UP } from '../auth/installation-shop.js';
import { loadShopContext } from '../db/shop-context.js';
import { withTransaction } from '../db/transaction.js';
import { scheduleJob } from '../jobs/job-store.js';
import { ApiError, ForbiddenError, RateLimitedError, ValidationError } from '../pipeline/api-errors.js';
import type { RateLimiter } from '../pipeline/hooks.js';
import { clientAddressOf } from '../pipeline/operation-router.js';
import type { Clock } from '../pipeline/server-clock.js';
import { parseInput } from '../pipeline/validate-input.js';
import { webhookBody } from './webhook-payload.js';
export const WEBHOOK_PATH = '/api/whatsapp/webhook';
export const WHATSAPP_WEBHOOK_JOB = 'whatsapp-webhook';
export const WHATSAPP_WEBHOOK_MAX_ATTEMPTS = 5;
export const SIGNATURE_HEADER = 'x-hub-signature-256';
export const SIGNATURE_REFUSED = 'The webhook signature is missing or wrong.';
export const VERIFY_REFUSED = 'The webhook verify token is wrong.';
export interface WebhookRouterDeps {
  pool?: pg.Pool;
  clock: Clock;
  rateLimiter: RateLimiter;
  appSecret: string;
  verifyToken: string;
  installationShop: InstallationShop;
  maxBodyBytes: number;
  /** Security log for refused calls: time, source address and reason only. */
  log: (line: string) => void;
}
/** Constant-time equality of two strings of any length. */
function sameText(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}
/** The X-Hub-Signature-256 Meta sends for `body`. */
export function webhookSignature(appSecret: string, body: Buffer | string): string {
  return `sha256=${createHmac('sha256', appSecret).update(body).digest('hex')}`;
}
const queryText = (req: Request, name: string): string | undefined => {
  const v = req.query[name];
  return typeof v === 'string' ? v : undefined;
};
export function createWhatsAppWebhookRouter(deps: WebhookRouterDeps): Router {
  const { pool, clock, rateLimiter, appSecret, verifyToken, installationShop, maxBodyBytes, log } = deps;
  const refuse = (req: Request, reason: string): void =>
    log(`[whatsapp] webhook refused: ${reason} from ${clientAddressOf(req)} at ${clock.now().toISOString()}`);
  const limit = async (req: Request): Promise<void> => {
    const answer = await rateLimiter({ operation: 'whatsappWebhook', userId: null, clientAddress: clientAddressOf(req) });
    if (!answer.allowed) throw new RateLimitedError();
  };
  const router = express.Router();
  router.get(WEBHOOK_PATH, async (req, res, next) => {
    try {
      await limit(req);
      const token = queryText(req, 'hub.verify_token');
      const challenge = queryText(req, 'hub.challenge');
      if (queryText(req, 'hub.mode') !== 'subscribe' || token === undefined || challenge === undefined || !sameText(token, verifyToken)) {
        refuse(req, 'verify token wrong');
        throw new ForbiddenError(VERIFY_REFUSED);
      }
      res.type('text/plain').send(challenge);
    } catch (err) {
      next(err);
    }
  });
  router.post(WEBHOOK_PATH, express.raw({ type: () => true, limit: maxBodyBytes }), async (req, res, next) => {
    try {
      await limit(req);
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const signature = req.get(SIGNATURE_HEADER);
      if (signature === undefined) {
        refuse(req, 'no signature');
        throw new ApiError('unauthenticated', SIGNATURE_REFUSED);
      }
      if (!sameText(signature, webhookSignature(appSecret, raw))) {
        refuse(req, 'wrong signature');
        throw new ApiError('unauthenticated', SIGNATURE_REFUSED);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString('utf8'));
      } catch {
        throw new ValidationError('body', 'The request body is not valid JSON.');
      }
      const body = parseInput(webhookBody, parsed);
      if (!pool) throw new Error('No database is configured (DATABASE_URL is not set)');
      const runKey = createHash('sha256').update(raw).digest('hex');
      await withTransaction(pool, async (client) => {
        const shopId = await installationShop(client);
        if (shopId === null) throw new Error(SHOP_NOT_SET_UP);
        const now = clock.now();
        await scheduleJob(client, await loadShopContext(client, shopId), {
          jobName: WHATSAPP_WEBHOOK_JOB,
          runKey,
          dueAt: now,
          maxAttempts: WHATSAPP_WEBHOOK_MAX_ATTEMPTS,
          now,
          payload: body as Record<string, unknown>,
        });
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  return router;
}
