/**
 * The SES email webhook (EP-29-S2 AC3, AC4) on the real app: SNS signature checked before any
 * work, the refusal log, the shop inbox and bucket checks, the subscription confirmation, the
 * rate-limit hook, and the one email-intake job a received email schedules. Bodies are signed
 * with a test key pair and the certificate fetcher is a fake: no call leaves 127.0.0.1.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EMAIL_WEBHOOK_PATH,
  OTHER_BUCKET_REFUSED,
  OTHER_MAILBOX_REFUSED,
  SNS_SIGNATURE_REFUSED,
} from '../../src/email-intake/email-webhook-router.js';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import {
  BUCKET,
  fakeCertFetcher,
  fakeConfirmSubscription,
  INBOX,
  otherKey,
  SETTINGS,
  SUBSCRIBE_URL,
  sesReceivedMessage,
  signSns,
  snsNotification,
  snsSubscription,
} from './email-test-helpers.js';
const SENDER = 'orders@srimurugan.example';
const SUBJECT = 'PO 4471 two bangles';
const received = (sesMessageId: string, extra: Parameters<typeof sesReceivedMessage>[0] = {}) =>
  snsNotification(sesReceivedMessage({ sesMessageId, source: SENDER, subject: SUBJECT, ...extra }));
describeDb('EP-29-S2 email webhook (SES -> SNS)', () => {
  let h: Harness;
  const lines: string[] = [];
  const limited: string[] = [];
  let refuseRate = false;
  const certs = fakeCertFetcher();
  const confirmations = fakeConfirmSubscription();
  beforeAll(async () => {
    h = await startHarness({
      emailIntake: { settings: SETTINGS, fetchCert: certs.fetchCert, confirmSubscription: confirmations.confirm, log: (l) => lines.push(l) },
      rateLimiter: (info) => {
        limited.push(`${info.operation} ${info.userId}`);
        return { allowed: !refuseRate };
      },
    });
  });
  afterAll(async () => {
    await h?.close();
  });
  // SNS posts its JSON as text/plain.
  const post = (body: unknown) =>
    fetch(`${h.base}${EMAIL_WEBHOOK_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain; charset=UTF-8', 'x-amz-sns-message-type': 'Notification' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const jobs = async () =>
    (
      await h.pool.query<{ run_key: string; status: string; due_at: Date; payload: unknown; max_attempts: number }>(
        `select run_key, status, due_at, payload, max_attempts from pending_jobs
          where shop_id = $1 and job_name = 'email-intake' order by created_at`,
        [h.shop.shopId],
      )
    ).rows;
  const clear = () => h.pool.query("delete from pending_jobs where shop_id = $1 and job_name = 'email-intake'", [h.shop.shopId]);
  const refusedLine = (reason: string) => `[email] webhook refused: ${reason} from ::ffff:127.0.0.1 at ${SERVER_NOW.toISOString()}`;
  describe('AC3: a missing or wrong SNS signature is refused, nothing is stored, the log has no body or address', () => {
    it('no signature, a wrong signature, another key and a body that is not JSON are all 401 unauthenticated', async () => {
      lines.length = 0;
      const good = signSns(received('ses-ac3'));
      const { Signature: _s, ...unsigned } = good;
      const bodies = [unsigned, { ...good, Message: good.Message.replace(SUBJECT, 'PO 9999') }, signSns(received('ses-ac3'), { key: otherKey }), 'not json'];
      for (const body of bodies) {
        const res = await post(body);
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ code: 'unauthenticated', message: SNS_SIGNATURE_REFUSED });
      }
      expect(await jobs()).toEqual([]);
      expect(lines).toEqual([
        refusedLine('no signature'),
        refusedLine('wrong signature'),
        refusedLine('wrong signature'),
        refusedLine('not an SNS notification'),
      ]);
    });
    it('the refusal log holds reason, address and time only: no body, subject or email address', () => {
      const all = lines.join('\n');
      for (const secret of [SENDER, INBOX, SUBJECT, 'srimurugan', 'ses-ac3', BUCKET]) expect(all).not.toContain(secret);
    });
  });
  describe('AC4: an email for another mailbox', () => {
    it('is 403 forbidden and schedules no job', async () => {
      await clear();
      lines.length = 0;
      const res = await post(signSns(received('ses-ac4', { recipients: ['accounts@jgdjewellers.in'] })));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ code: 'forbidden', message: OTHER_MAILBOX_REFUSED });
      expect(await jobs()).toEqual([]);
      expect(lines).toEqual([refusedLine('not the shop inbox')]);
    });
    it('a notification naming another bucket is a validation error and schedules no job', async () => {
      const res = await post(signSns(received('ses-bucket', { bucket: 'someone-else' })));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'validation', message: OTHER_BUCKET_REFUSED });
      expect(await jobs()).toEqual([]);
    });
  });
  describe('a verified received email', () => {
    it('answers 200 with one email-intake job keyed by the SES message id; a redelivery is the same job', async () => {
      await clear();
      // The shop inbox matches in any case.
      const message = received('ses-good-1', { recipients: ['ORDERS@JGDJewellers.in'] });
      const res = await post(signSns(message));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      // SNS redelivers with a new SNS MessageId and the same SES message.
      expect((await post(signSns({ ...message, MessageId: 'sns-redelivery' }, { version: '1' }))).status).toBe(200);
      expect(await jobs()).toEqual([
        {
          run_key: 'ses-good-1',
          status: 'pending',
          due_at: SERVER_NOW,
          payload: {
            bucket: BUCKET,
            key: 'inbound/ses-good-1',
            sesMessageId: 'ses-good-1',
            receivedAt: '2026-12-01T10:00:00.000Z',
            verdicts: { virus: null, spam: null, spf: null, dkim: null },
          },
          max_attempts: 5,
        },
      ]);
      expect(certs.urls.every((u) => u.startsWith('https://sns.ap-south-1.amazonaws.com/'))).toBe(true);
      await clear();
    });
    it("SES's virus, spam, SPF and DKIM verdicts are handed to the job", async () => {
      await clear();
      const message = received('ses-verdicts', { verdicts: { virus: 'FAIL', spam: 'PASS', spf: 'FAIL', dkim: 'GRAY' } });
      expect((await post(signSns(message))).status).toBe(200);
      expect((await jobs()).map((j) => (j.payload as { verdicts: unknown }).verdicts)).toEqual([
        { virus: 'FAIL', spam: 'PASS', spf: 'FAIL', dkim: 'GRAY' },
      ]);
      await clear();
    });
    it('an SES notification that is not a received email is acknowledged without a job', async () => {
      const res = await post(signSns(snsNotification({ notificationType: 'Bounce' })));
      expect(res.status).toBe(200);
      expect(await jobs()).toEqual([]);
    });
  });
  describe('the SNS subscription', () => {
    it('a signed confirmation is confirmed through its SubscribeURL and answered 200', async () => {
      confirmations.urls.length = 0;
      const res = await post(signSns(snsSubscription()));
      expect(res.status).toBe(200);
      expect(confirmations.urls).toEqual([SUBSCRIBE_URL]);
    });
    it('a SubscribeURL off the SNS hosts is refused and not visited', async () => {
      confirmations.urls.length = 0;
      lines.length = 0;
      const res = await post(signSns(snsSubscription({ SubscribeURL: 'https://evil.example/confirm' })));
      expect(res.status).toBe(401);
      expect(confirmations.urls).toEqual([]);
      expect(lines).toEqual([refusedLine('subscribe URL not allowed')]);
    });
  });
  it('the rate-limit hook applies to the webhook, with no user', async () => {
    limited.length = 0;
    refuseRate = true;
    try {
      expect((await post(signSns(received('ses-limited')))).status).toBe(429);
    } finally {
      refuseRate = false;
    }
    expect(limited).toEqual(['emailWebhook null']);
    expect(await jobs()).toEqual([]);
  });
  it('with email intake off (EMAIL_INTAKE_MODE unset) the route does not exist', async () => {
    const off = await startHarness();
    try {
      const res = await fetch(`${off.base}${EMAIL_WEBHOOK_PATH}`, { method: 'POST', body: '{}' });
      expect(res.status).toBe(404);
    } finally {
      await off.close();
    }
  });
});
