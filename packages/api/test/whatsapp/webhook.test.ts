/**
 * The inbound webhook (EP-12-S6) on the real app: Meta's subscription check, the signature
 * checked before anything is parsed or stored, the rate-limit hook, the refusal log, and the
 * whatsapp-webhook job that does the work after the 200. No call leaves 127.0.0.1.
 */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { whatsappWebhookJob } from '../../src/whatsapp/inbound.js';
import { SIGNATURE_REFUSED, VERIFY_REFUSED, webhookSignature } from '../../src/whatsapp/webhook-router.js';
import { describeDb } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { FakeWhatsAppProvider } from './fake-provider.js';
import { fakeIntake, inboundOf, messagesChange, metaBody, textMessage } from './whatsapp-test-helpers.js';
const APP_SECRET = 'test-app-secret-7d1e0c';
const VERIFY_TOKEN = 'test-verify-token-51aa';
const PHONE = '919003744120';
const TEXT = 'Need 2 gold chains 22k, 20 g each';
const body = (id = 'wamid.S6.1') => JSON.stringify(metaBody(messagesChange(textMessage(id, PHONE, TEXT))));
describeDb('EP-12-S6 inbound webhook', () => {
  let h: Harness;
  const lines: string[] = [];
  const limited: string[] = [];
  let refuseRate = false;
  beforeAll(async () => {
    h = await startHarness({
      whatsapp: { webhook: { appSecret: APP_SECRET, verifyToken: VERIFY_TOKEN, log: (l) => lines.push(l) } },
      rateLimiter: (info) => {
        limited.push(`${info.operation} ${info.userId}`);
        return { allowed: !refuseRate };
      },
    });
  });
  afterAll(async () => {
    await h?.close();
  });
  const post = (raw: string, headers: Record<string, string> = {}) =>
    fetch(`${h.base}/api/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw });
  const signed = (raw: string, secret = APP_SECRET) => post(raw, { 'x-hub-signature-256': webhookSignature(secret, raw) });
  const jobs = async () =>
    (
      await h.pool.query<{ job_name: string; run_key: string; status: string; due_at: Date; payload: unknown; max_attempts: number }>(
        `select job_name, run_key, status, due_at, payload, max_attempts from pending_jobs
          where shop_id = $1 and job_name = 'whatsapp-webhook' order by created_at`,
        [h.shop.shopId],
      )
    ).rows;
  const clear = () => h.pool.query("delete from pending_jobs where shop_id = $1 and job_name = 'whatsapp-webhook'", [h.shop.shopId]);
  describe('AC2, AC3, AC5: refused calls store nothing and log no body or phone', () => {
    it('AC2: a wrong signature is unauthenticated; no job, InboundMessage, receipt or lead', async () => {
      lines.length = 0;
      const raw = body('wamid.S6.wrong');
      for (const res of [await signed(raw, 'another-secret'), await post(raw, { 'x-hub-signature-256': webhookSignature(APP_SECRET, `${raw} `) })]) {
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ code: 'unauthenticated', message: SIGNATURE_REFUSED });
      }
      expect(await jobs()).toEqual([]);
      expect(await inboundOf(h.pool, h.shop)).toEqual([]);
      expect(lines).toEqual([
        `[whatsapp] webhook refused: wrong signature from ::ffff:127.0.0.1 at ${SERVER_NOW.toISOString()}`,
        `[whatsapp] webhook refused: wrong signature from ::ffff:127.0.0.1 at ${SERVER_NOW.toISOString()}`,
      ]);
    });
    it('AC3: no signature header is refused the same way', async () => {
      lines.length = 0;
      const res = await post(body('wamid.S6.none'));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ code: 'unauthenticated', message: SIGNATURE_REFUSED });
      expect(await jobs()).toEqual([]);
      expect(await inboundOf(h.pool, h.shop)).toEqual([]);
      expect(lines).toEqual([`[whatsapp] webhook refused: no signature from ::ffff:127.0.0.1 at ${SERVER_NOW.toISOString()}`]);
    });
    it('AC5: the refusal log holds time, address and reason, and no body text or phone', () => {
      const all = lines.join('\n');
      expect(all).toMatch(/at 2026-11-21T10:00:00\.000Z/);
      expect(all).not.toContain(PHONE);
      expect(all).not.toContain('9003744120');
      expect(all).not.toContain('gold chains');
    });
  });
  describe('AC1: a signed call is accepted and handed to the webhook job', () => {
    it('answers 200 at once with one pending whatsapp-webhook job holding the checked body; a redelivered body is the same job', async () => {
      await clear();
      const raw = body();
      const res = await signed(raw);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(await signed(raw).then((r) => r.status)).toBe(200);
      expect(await jobs()).toEqual([
        {
          job_name: 'whatsapp-webhook',
          run_key: createHash('sha256').update(raw).digest('hex'),
          status: 'pending',
          due_at: SERVER_NOW,
          payload: JSON.parse(raw),
          max_attempts: 5,
        },
      ]);
      // Nothing is stored before the job runs.
      expect(await inboundOf(h.pool, h.shop)).toEqual([]);
    });
    it('the job then stores the message and hands it to lead intake', async () => {
      const intake = fakeIntake();
      const job = whatsappWebhookJob({ pool: h.pool, provider: new FakeWhatsAppProvider(), intake, optOutKeywords: ['STOP'], log: () => {} });
      await makeScheduler(h.pool, manualClock(SERVER_NOW), h.shop, [job]).tick();
      expect((await jobs()).map((j) => j.status)).toEqual(['done']);
      expect((await inboundOf(h.pool, h.shop)).map((r) => [r.provider_message_id, r.sender_phone, r.text, r.handed_to_lead_code])).toEqual([
        ['wamid.S6.1', '+919003744120', TEXT, 'LD-2026-301'],
      ]);
      expect(intake.handoffs).toHaveLength(1);
    });
    it('a signed body with a receipt status this code does not know is accepted, not refused', async () => {
      await clear();
      const raw = JSON.stringify(
        metaBody({
          field: 'messages',
          value: { messages: [textMessage('wamid.S6.2', PHONE, TEXT)], statuses: [{ id: 'wamid.out.1', status: 'deleted', timestamp: '1764567000' }] },
        }),
      );
      expect((await signed(raw)).status).toBe(200);
      expect(await jobs()).toHaveLength(1);
      await clear();
    });
    it('a signed body of the wrong shape is a validation error and stores nothing', async () => {
      await clear();
      for (const raw of ['{"object":"page","entry":[]}', JSON.stringify(metaBody({ field: 'messages', value: { messages: [{ id: 'x' }] } })), 'not json']) {
        const res = await signed(raw);
        expect(res.status).toBe(400);
        expect(((await res.json()) as { code: string }).code).toBe('validation');
      }
      expect(await jobs()).toEqual([]);
    });
  });
  describe('AC4: the subscription check', () => {
    const verify = (query: string) => fetch(`${h.base}/api/whatsapp/webhook?${query}`);
    it('answers the challenge only with the configured verify token', async () => {
      const ok = await verify(`hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=1158201444`);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toBe('1158201444');
      for (const query of [
        'hub.mode=subscribe&hub.verify_token=guess&hub.challenge=1158201444',
        `hub.mode=unsubscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=1158201444`,
        'hub.mode=subscribe&hub.challenge=1158201444',
      ]) {
        const res = await verify(query);
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ code: 'forbidden', message: VERIFY_REFUSED });
      }
    });
  });
  it('the rate-limit hook applies to the webhook, with no user', async () => {
    limited.length = 0;
    refuseRate = true;
    try {
      const res = await signed(body('wamid.S6.limited'));
      expect(res.status).toBe(429);
    } finally {
      refuseRate = false;
    }
    expect(limited).toEqual(['whatsappWebhook null']);
  });
  it('without webhook settings (WhatsApp not in whatsapp mode) the route does not exist', async () => {
    const off = await startHarness();
    try {
      const res = await fetch(`${off.base}/api/whatsapp/webhook`, { method: 'POST', body: '{}' });
      expect(res.status).toBe(404);
    } finally {
      await off.close();
    }
  });
});
