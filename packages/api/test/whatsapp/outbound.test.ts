/**
 * Outbound sends (EP-12-S3, S4, S5, S11, S12 send path, S1 AC5) with a FakeWhatsAppProvider and
 * the people of the EP-11 tests: Sanjay Seth (owner, +91 98410 33333), Vijay Kumar (karigar),
 * and customers with or without WhatsApp consent. One test runs the Meta client against a local
 * node:http server to scan its log as well (S11 AC2).
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { metaCloudProvider } from '../../src/whatsapp/meta-cloud-provider.js';
import {
  CONSENT_OFF,
  type OutboundDeps,
  type OutboundFailure,
  SEND_RUNNING,
  STALE_QUEUED_MS,
  STALE_QUEUED_REASON,
  type SendResult,
  sendSessionMessage,
  sendTemplateMessage,
  WINDOW_CLOSED,
} from '../../src/whatsapp/outbound.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { type NotifyShop, notifyShop } from '../notifications/notify-test-helpers.js';
import { manualClock } from '../jobs/job-test-helpers.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { FakeWhatsAppProvider } from './fake-provider.js';
import { addInbound, addSenders, addTemplate, addWaCustomer, DEFAULT_SENDER_REF, outboundOf } from './whatsapp-test-helpers.js';
// 11:00 in the shop on 1 Dec 2026.
const NOW = '2026-12-01T05:30:00.000Z';
const EDIT_TOKEN = { name: 'edit_token', purpose: 'edit_token', body: 'JGD: confirm edit to {{1}}. Token {{2}}', secretVariables: [2] };
const TOKEN = '480913';
const TOKEN_REF = 'edt-7f3a1c';
const editParams = () => ['TAG-8841', { secret: TOKEN, reference: TOKEN_REF }];
describeDb('EP-12 outbound sends', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });
  interface Setup {
    shop: NotifyShop;
    fake: FakeWhatsAppProvider;
    deps: OutboundDeps;
    logs: string[];
    failures: OutboundFailure[];
    clock: ReturnType<typeof manualClock>;
  }
  async function setup(): Promise<Setup> {
    const shop = await notifyShop(pool, 'WhatsApp outbound shop');
    await addSenders(pool, shop.ctx);
    const fake = new FakeWhatsAppProvider();
    await addTemplate(pool, shop.ctx, EDIT_TOKEN, fake);
    await addTemplate(pool, shop.ctx, { name: 'wish_birthday', purpose: 'wish', body: 'Happy birthday {{1}} from JGD.', status: 'pending' }, fake);
    await addTemplate(pool, shop.ctx, { name: 'wish_greeting', purpose: 'wish', body: 'Warm wishes {{1}} from all of us at JGD.' }, fake);
    await addTemplate(pool, shop.ctx, { name: 'vip_bridal', purpose: 'broadcast', body: 'Our new bridal collection is in, {{1}}.' }, fake);
    await addTemplate(pool, shop.ctx, { name: 'jgd_job_overdue', body: 'Job {{1}} ({{2}}) was due {{3}} · {{4}} days over' }, fake);
    await addTemplate(pool, shop.ctx, { name: 'jgd_lead_late', body: '{{1}} ({{2}}) passed its {{3}}-hour timer' }, fake);
    const logs: string[] = [];
    const failures: OutboundFailure[] = [];
    const clock = manualClock(NOW);
    const deps: OutboundDeps = {
      pool,
      provider: fake,
      clock,
      defaultSenderRef: DEFAULT_SENDER_REF,
      log: (l) => logs.push(l),
      reportFailure: (f) => {
        failures.push(f);
      },
    };
    return { shop, fake, deps, logs, failures, clock };
  }
  const sendEditToken = (s: Setup, extra: { idempotencyKey?: string; finalAttempt?: boolean } = {}) =>
    sendTemplateMessage(s.deps, s.shop.ctx, {
      templateName: 'edit_token',
      recipient: { type: 'user', id: s.shop.sanjay.id },
      params: editParams(),
      source: { kind: 'edit_token', id: 'ED-2026-0041' },
      ...extra,
    });
  describe('S3 template messages', () => {
    it('AC1, AC2, S11 AC1: the edit token goes to Sanjay as on mockup 05; the stored values hold TAG-8841 and a reference only', async () => {
      const s = await setup();
      const result = await sendEditToken(s);
      expect(result).toEqual({ status: 'sent', messageId: 'WA-2026-00001', providerMessageId: 'wamid.fake.1', repeated: false });
      expect(s.fake.delivered).toEqual([
        {
          to: '+919841033333',
          from: 'pn-1001',
          templateName: 'edit_token',
          text: 'JGD: confirm edit to TAG-8841. Token 480913',
          providerMessageId: 'wamid.fake.1',
        },
      ]);
      const rows = await outboundOf(pool, s.shop.ctx);
      expect(rows).toEqual([
        expect.objectContaining({
          code: 'WA-2026-00001',
          recipient_type: 'user',
          recipient_user_id: s.shop.sanjay.id,
          recipient_phone: '+919841033333',
          sender_ref: 'pn-1001',
          template_name: 'edit_token',
          session: false,
          variables: ['TAG-8841', { ref: TOKEN_REF }],
          provider_message_id: 'wamid.fake.1',
          status: 'sent',
          source_kind: 'edit_token',
          source_id: 'ED-2026-0041',
        }),
      ]);
      expect(rows[0].sent_at?.toISOString()).toBe(NOW);
      const stored = JSON.stringify(rows);
      expect(stored).not.toContain(TOKEN);
      expect(stored).not.toContain('480 913');
    });
    it('AC3: a pending template is refused with the sentence and no provider call', async () => {
      const s = await setup();
      const priya = await addWaCustomer(pool, s.shop.ctx, { name: 'Priya Malhotra', phone: '+919800000801', optedIn: true });
      const result = await sendTemplateMessage(s.deps, s.shop.ctx, {
        templateName: 'wish_birthday',
        recipient: { type: 'customer', id: priya.id },
        params: ['Priya'],
      });
      expect(result).toEqual({
        status: 'refused',
        reason: 'template_not_approved',
        message: 'The WhatsApp template wish_birthday is not approved yet, so this message was not sent.',
      });
      const unknown = await sendTemplateMessage(s.deps, s.shop.ctx, {
        templateName: 'no_such_template',
        recipient: { type: 'customer', id: priya.id },
        params: [],
      });
      expect(unknown).toMatchObject({ status: 'refused', reason: 'template_not_approved' });
      expect(s.fake.calls).toEqual([]);
      expect(await outboundOf(pool, s.shop.ctx)).toEqual([]);
    });
    it('AC4: fewer values than the template needs, or a plain value for the secret, is refused and nothing is stored', async () => {
      const s = await setup();
      const short = await sendTemplateMessage(s.deps, s.shop.ctx, {
        templateName: 'edit_token',
        recipient: { type: 'user', id: s.shop.sanjay.id },
        params: ['TAG-8841'],
      });
      expect(short).toEqual({
        status: 'refused',
        reason: 'variables_missing',
        message: 'The WhatsApp template edit_token needs 2 values, not 1, so this message was not sent.',
      });
      const plain = await sendTemplateMessage(s.deps, s.shop.ctx, {
        templateName: 'edit_token',
        recipient: { type: 'user', id: s.shop.sanjay.id },
        params: ['TAG-8841', TOKEN],
      });
      expect(plain).toEqual({
        status: 'refused',
        reason: 'variables_missing',
        message: 'The WhatsApp template edit_token needs a token reference for {{2}}, so this message was not sent.',
      });
      expect(s.fake.calls).toEqual([]);
      expect(await outboundOf(pool, s.shop.ctx)).toEqual([]);
    });
    it('AC5: the same send twice with one idempotency key calls the provider once and stores one message', async () => {
      const s = await setup();
      let release = () => {};
      s.fake.holdNext(new Promise<void>((resolve) => {
        release = resolve;
      }));
      const first = sendEditToken(s, { idempotencyKey: 'notify:NT-2026-00042' });
      while (s.fake.calls.length === 0) await new Promise((r) => setTimeout(r, 5));
      // The second arrives while the first is with the provider.
      await expect(sendEditToken(s, { idempotencyKey: 'notify:NT-2026-00042' })).rejects.toThrow(SEND_RUNNING);
      release();
      const sent = (await first) as Extract<SendResult, { status: 'sent' }>;
      expect(sent.status).toBe('sent');
      // A later repeat answers the first result without calling anybody.
      expect(await sendEditToken(s, { idempotencyKey: 'notify:NT-2026-00042' })).toEqual({ ...sent, repeated: true });
      expect(s.fake.calls).toHaveLength(1);
      expect(await outboundOf(pool, s.shop.ctx)).toHaveLength(1);
    });
    it('a row left queued past the provider timeout no longer blocks its key: the next send gives it up and sends', async () => {
      const s = await setup();
      // The first send's process never records an outcome (it died, or the update failed).
      s.fake.holdNext(new Promise<void>(() => {}));
      void sendEditToken(s, { idempotencyKey: 'notify:NT-2026-00043' });
      while (s.fake.calls.length === 0) await new Promise((r) => setTimeout(r, 5));
      s.clock.advance(STALE_QUEUED_MS - 1000);
      await expect(sendEditToken(s, { idempotencyKey: 'notify:NT-2026-00043' })).rejects.toThrow(SEND_RUNNING);
      s.clock.advance(2000);
      const retried = await sendEditToken(s, { idempotencyKey: 'notify:NT-2026-00043' });
      expect(retried).toEqual({ status: 'sent', messageId: 'WA-2026-00002', providerMessageId: 'wamid.fake.1', repeated: false });
      expect((await outboundOf(pool, s.shop.ctx)).map((r) => [r.code, r.status, r.failure_reason])).toEqual([
        ['WA-2026-00001', 'failed', STALE_QUEUED_REASON],
        ['WA-2026-00002', 'sent', null],
      ]);
      expect(await sendEditToken(s, { idempotencyKey: 'notify:NT-2026-00043' })).toEqual({ ...retried, repeated: true });
    });
  });
  describe('S3 AC6, S4 AC4: no browser session can send', () => {
    let h: UsersHarness;
    beforeAll(async () => {
      h = await startUsersHarness({ whatsapp: { provider: new FakeWhatsAppProvider() } });
    });
    afterAll(async () => {
      await h?.close();
    });
    it.each(['sendWhatsAppTemplate', 'sendWhatsAppSession', 'sendTemplateMessage', 'sendSessionMessage'])(
      '%s answers not_found for owner, staff and karigar',
      async (op) => {
        const karigar = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Vijay Kumar', role: 'karigar' }));
        for (const session of [h.owner, h.session, karigar]) {
          const res = await h.call(op, { templateName: 'edit_token', recipient: { type: 'user', id: h.ownerId }, params: [] }, { session });
          expect(res.status).toBe(404);
          expect(res.body.code).toBe('not_found');
        }
        const { rows } = await h.pool.query('select 1 from whatsapp_outbound_messages where shop_id = $1', [h.shop.shopId]);
        expect(rows).toEqual([]);
      },
    );
  });
  describe('S4 session messages', () => {
    it('AC1: inside an open window the text goes out without a template, flagged as a session message', async () => {
      const s = await setup();
      const meera = await addWaCustomer(pool, s.shop.ctx, { name: 'Meera Iyer', phone: '+91 90037 44120', optedIn: true });
      // The window ends at 18:00 tomorrow in the shop; it is 11:00 today.
      await addInbound(pool, s.shop.ctx, '+919003744120', new Date('2026-12-02T12:30:00.000Z'));
      const result = await sendSessionMessage(s.deps, s.shop.ctx, {
        recipient: { type: 'customer', id: meera.id },
        text: 'Your ring is ready for collection.',
        source: { kind: 'reply', id: 'LD-2026-301' },
      });
      expect(result).toMatchObject({ status: 'sent', messageId: 'WA-2026-00001' });
      expect(s.fake.delivered).toMatchObject([{ to: '+919003744120', templateName: null, text: 'Your ring is ready for collection.' }]);
      expect(await outboundOf(pool, s.shop.ctx)).toEqual([
        expect.objectContaining({
          recipient_type: 'customer',
          recipient_customer_id: meera.id,
          session: true,
          template_name: null,
          session_text: 'Your ring is ready for collection.',
          status: 'sent',
        }),
      ]);
    });
    it('AC2: after the window ended the send is refused with the sentence and no provider call', async () => {
      const s = await setup();
      const meera = await addWaCustomer(pool, s.shop.ctx, { name: 'Meera Iyer', phone: '+919003744120', optedIn: true });
      // Ended at 18:00 yesterday in the shop.
      await addInbound(pool, s.shop.ctx, '+919003744120', new Date('2026-11-30T12:30:00.000Z'));
      const result = await sendSessionMessage(s.deps, s.shop.ctx, { recipient: { type: 'customer', id: meera.id }, text: 'Hello again' });
      expect(result).toEqual({
        status: 'refused',
        reason: 'window_closed',
        message: 'The conversation with this number has closed, so only an approved template can be sent.',
      });
      expect(WINDOW_CLOSED).toBe(result.status === 'refused' ? result.message : '');
      // A number that never wrote has no window either.
      const other = await addWaCustomer(pool, s.shop.ctx, { name: 'Anil Shah', phone: '+919800000802', optedIn: true });
      expect(await sendSessionMessage(s.deps, s.shop.ctx, { recipient: { type: 'customer', id: other.id }, text: 'Hi' })).toMatchObject({
        reason: 'window_closed',
      });
      expect(s.fake.calls).toEqual([]);
      expect(await outboundOf(pool, s.shop.ctx)).toEqual([]);
    });
    it('AC3: a customer with optedIn false is refused by the consent check, even with the window open', async () => {
      const s = await setup();
      const kavita = await addWaCustomer(pool, s.shop.ctx, { name: 'Kavita Joshi', phone: '+919800000803', optedIn: false });
      await addInbound(pool, s.shop.ctx, '+919800000803', new Date('2026-12-02T12:30:00.000Z'));
      expect(await sendSessionMessage(s.deps, s.shop.ctx, { recipient: { type: 'customer', id: kavita.id }, text: 'Hello' })).toEqual({
        status: 'refused',
        reason: 'consent_off',
        message: CONSENT_OFF,
      });
      expect(s.fake.calls).toEqual([]);
    });
    it('session text carries no price', async () => {
      const s = await setup();
      const meera = await addWaCustomer(pool, s.shop.ctx, { name: 'Meera Iyer', phone: '+919003744120', optedIn: true });
      await addInbound(pool, s.shop.ctx, '+919003744120', new Date('2026-12-02T12:30:00.000Z'));
      expect(
        await sendSessionMessage(s.deps, s.shop.ctx, { recipient: { type: 'customer', id: meera.id }, text: 'The ring is ₹ 45,000.' }),
      ).toEqual({ status: 'refused', reason: 'price_in_text', message: 'WhatsApp messages in v1 carry no price.' });
      expect(s.fake.calls).toEqual([]);
    });
  });
  describe('S5 consent at send time', () => {
    it('AC1: Priya Malhotra, opted in, gets her wish', async () => {
      const s = await setup();
      const priya = await addWaCustomer(pool, s.shop.ctx, { name: 'Priya Malhotra', phone: '+919800000801', optedIn: true });
      const result = await sendTemplateMessage(s.deps, s.shop.ctx, {
        templateName: 'wish_greeting',
        recipient: { type: 'customer', id: priya.id },
        params: ['Priya'],
        source: { kind: 'wish', id: 'WS-2026-0001' },
      });
      expect(result.status).toBe('sent');
      expect(s.fake.delivered).toMatchObject([{ to: '+919800000801', text: 'Warm wishes Priya from all of us at JGD.' }]);
    });
    it('AC2: a customer not opted in gets no provider call and the reason consent off', async () => {
      const s = await setup();
      const ravi = await addWaCustomer(pool, s.shop.ctx, { name: 'Ravi Shankar', phone: '+919800000804', optedIn: false });
      expect(
        await sendTemplateMessage(s.deps, s.shop.ctx, { templateName: 'wish_greeting', recipient: { type: 'customer', id: ravi.id }, params: ['Ravi'] }),
      ).toEqual({ status: 'refused', reason: 'consent_off', message: 'This customer has not agreed to WhatsApp messages, so nothing was sent.' });
      // An erased customer is never messaged either.
      await pool.query("update customers set status = 'erased', phone = null where shop_id = $1 and id = $2", [s.shop.shopId, ravi.id]);
      expect(
        await sendTemplateMessage(s.deps, s.shop.ctx, { templateName: 'wish_greeting', recipient: { type: 'customer', id: ravi.id }, params: ['Ravi'] }),
      ).toMatchObject({ reason: 'consent_off' });
      expect(s.fake.calls).toEqual([]);
      expect(await outboundOf(pool, s.shop.ctx)).toEqual([]);
    });
    it('AC3: of 86 VIP Bridal customers queued, the one who opts out after queueing is refused and 85 are sent', async () => {
      const s = await setup();
      const queued: string[] = [];
      for (let i = 0; i < 86; i += 1) {
        const c = await addWaCustomer(pool, s.shop.ctx, {
          name: `Bridal customer ${i + 1}`,
          phone: `+9197${String(10_000_000 + i).padStart(8, '0')}`,
          optedIn: true,
          group: 'VIP Bridal',
        });
        queued.push(c.id);
      }
      // One opts out after the broadcast was queued.
      await pool.query('update customers set opted_in = false where shop_id = $1 and id = $2', [s.shop.shopId, queued[40]]);
      const results: SendResult[] = [];
      for (const id of queued) {
        results.push(
          await sendTemplateMessage(s.deps, s.shop.ctx, {
            templateName: 'vip_bridal',
            recipient: { type: 'customer', id },
            params: ['VIP Bridal'],
            idempotencyKey: `broadcast:BC-2026-0007:${id}`,
            source: { kind: 'broadcast', id: 'BC-2026-0007', requestedByUserId: s.shop.rajesh.id },
          }),
        );
      }
      expect(results.filter((r) => r.status === 'sent')).toHaveLength(85);
      expect(results[40]).toMatchObject({ status: 'refused', reason: 'consent_off' });
      expect(s.fake.calls).toHaveLength(85);
      expect(await outboundOf(pool, s.shop.ctx)).toHaveLength(85);
    });
    it('AC4: a job reminder to Vijay Kumar (karigar) needs no customer consent', async () => {
      const s = await setup();
      const result = await sendTemplateMessage(s.deps, s.shop.ctx, {
        templateName: 'jgd_job_overdue',
        recipient: { type: 'user', id: s.shop.vijay.id },
        params: ['JOB-2026-118', 'Gold bangle', '28 Nov 2026', '3'],
      });
      expect(result.status).toBe('sent');
      expect(s.fake.delivered.at(-1)?.text).toBe('Job JOB-2026-118 (Gold bangle) was due 28 Nov 2026 · 3 days over');
      expect((await outboundOf(pool, s.shop.ctx))[0]).toMatchObject({ recipient_type: 'user', recipient_user_id: s.shop.vijay.id });
    });
  });
  describe('S1 AC5 sender identities', () => {
    it('a named sender is used; an unknown sender is refused with no provider call', async () => {
      const s = await setup();
      const desk = await sendTemplateMessage(s.deps, s.shop.ctx, {
        templateName: 'jgd_lead_late',
        recipient: { type: 'user', id: s.shop.sanjay.id },
        sender: 'JGD Desk',
        params: ['Bridal set', 'LD-2026-214', '4'],
      });
      expect(desk.status).toBe('sent');
      expect(s.fake.delivered[0].from).toBe('pn-1002');
      const unknown = await sendTemplateMessage(s.deps, s.shop.ctx, {
        templateName: 'jgd_lead_late',
        recipient: { type: 'user', id: s.shop.sanjay.id },
        sender: 'Priya (Manager)',
        params: ['Bridal set', 'LD-2026-214', '4'],
      });
      expect(unknown).toEqual({ status: 'refused', reason: 'sender_unknown', message: 'The WhatsApp sender Priya (Manager) is not set up.' });
      expect(s.fake.calls).toHaveLength(1);
    });
  });
  describe('S11 secrets out of logs and stored messages', () => {
    it('AC2: after an edit code is sent, the api log, the provider client log and the audit log hold no 6 digits', async () => {
      const s = await setup();
      const providerLog: string[] = [];
      const server: Server = createServer((_req, res) => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ messages: [{ id: 'wamid.local.1' }] }));
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      try {
        const meta = metaCloudProvider({
          accessToken: 'fake-token-s11',
          businessAccountId: 'waba-1',
          apiBaseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v21.0`,
          log: (l) => providerLog.push(l),
        });
        const result = await sendTemplateMessage({ ...s.deps, provider: meta }, s.shop.ctx, {
          templateName: 'edit_token',
          recipient: { type: 'user', id: s.shop.sanjay.id },
          params: editParams(),
        });
        expect(result.status).toBe('sent');
      } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      const audit = await pool.query<{ t: string }>('select row_to_json(a)::text as t from audit_entries a where shop_id = $1', [s.shop.shopId]);
      const everything = [...s.logs, ...providerLog, ...audit.rows.map((r) => r.t)].join('\n');
      expect(providerLog.length + s.logs.length).toBeGreaterThan(0);
      for (const leak of [TOKEN, '480 913']) expect(everything).not.toContain(leak);
    });
    it('AC3: a provider error that echoes the request body is stored and logged with the secret redacted', async () => {
      const s = await setup();
      s.fake.failNext({ kind: 'rejected', code: 131008, message: `Bad body: confirm edit to TAG-8841. Token ${TOKEN} (480 913)` });
      const result = await sendEditToken(s);
      expect(result.status).toBe('failed');
      const [row] = await outboundOf(pool, s.shop.ctx);
      expect(row.status).toBe('failed');
      expect(row.failure_reason).toContain('[redacted]');
      const everything = [JSON.stringify(row), JSON.stringify(result), ...s.logs, JSON.stringify(s.failures)].join('\n');
      for (const leak of [TOKEN, '480 913']) expect(everything).not.toContain(leak);
    });
  });
  describe('S12 failed sends', () => {
    it('AC1, AC2: a timeout marks the message failed with reason timeout; the retry with the same key sends one new message', async () => {
      const s = await setup();
      s.fake.failNext({ kind: 'timeout' });
      const params = ['BATCH-2026-044 will not weigh up', 'LD-2026-214', '4'];
      const send = (finalAttempt: boolean) =>
        sendTemplateMessage(s.deps, s.shop.ctx, {
          templateName: 'jgd_lead_late',
          recipient: { type: 'user', id: s.shop.sanjay.id },
          params,
          idempotencyKey: 'notify:NT-2026-00044',
          source: { kind: 'notification', id: 'NT-2026-00044' },
          finalAttempt,
        });
      expect(await send(false)).toEqual({ status: 'failed', messageId: 'WA-2026-00001', reason: 'timeout' });
      expect(s.failures).toEqual([]);
      expect(await send(false)).toMatchObject({ status: 'sent', messageId: 'WA-2026-00002', repeated: false });
      const rows = await outboundOf(pool, s.shop.ctx);
      expect(rows.map((r) => [r.code, r.status, r.failure_reason, r.idempotency_key])).toEqual([
        ['WA-2026-00001', 'failed', 'timeout', 'notify:NT-2026-00044'],
        ['WA-2026-00002', 'sent', null, 'notify:NT-2026-00044'],
      ]);
      expect(s.fake.delivered).toHaveLength(1);
      expect(s.fake.calls).toHaveLength(2);
    });
    it('AC3: a failure on the last attempt goes to the alerting hook with message id, template name and error code only', async () => {
      const s = await setup();
      s.fake.failNext({ kind: 'unavailable', message: 'The WhatsApp provider answered 503 for +919841033333' });
      const result = await sendEditToken(s, { finalAttempt: true });
      expect(result.status).toBe('failed');
      expect(s.failures).toEqual([{ shopId: s.shop.shopId, messageId: 'WA-2026-00001', templateName: 'edit_token', errorCode: 'unavailable' }]);
      const reported = JSON.stringify(s.failures);
      for (const leak of ['9841033333', 'TAG-8841', TOKEN, TOKEN_REF, 'confirm edit']) expect(reported).not.toContain(leak);
    });
    it('AC5: a refusal because the template was rejected names the template and Meta’s code', async () => {
      const s = await setup();
      s.fake.failNext({ kind: 'rejected', code: 132001, message: '(#132001) Template name does not exist in the translation' });
      const result = await sendTemplateMessage(s.deps, s.shop.ctx, {
        templateName: 'jgd_lead_late',
        recipient: { type: 'user', id: s.shop.sanjay.id },
        params: ['Bridal set', 'LD-2026-214', '4'],
      });
      expect(result.status).toBe('failed');
      const reason = result.status === 'failed' ? result.reason : '';
      expect(reason).toContain('The WhatsApp template jgd_lead_late was refused by the provider (provider error 132001)');
      expect((await outboundOf(pool, s.shop.ctx))[0].failure_reason).toBe(reason);
      expect(s.failures).toEqual([expect.objectContaining({ templateName: 'jgd_lead_late', errorCode: '132001' })]);
    });
  });
});
