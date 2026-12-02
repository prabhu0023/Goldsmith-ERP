/**
 * Inbound messages (EP-12-S7) and the opt-out keyword (EP-12-S10) through the whatsapp-webhook
 * job, with the scheduler on a test clock, a lead intake double and a FakeWhatsAppProvider.
 * Priya Malhotra (+91 90037 44120) is an opted-in customer; Sanjay Seth is the owner.
 */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { whatsappWebhookJob } from '../../src/whatsapp/inbound.js';
import { recordingLeadIntake } from '../../src/whatsapp/lead-intake.js';
import { CONSENT_OFF, sendTemplateMessage } from '../../src/whatsapp/outbound.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { notifyShop } from '../notifications/notify-test-helpers.js';
import { releaseTogether } from '../support/concurrency.js';
import { FakeWhatsAppProvider } from './fake-provider.js';
import {
  addSenders,
  addTemplate,
  addWaCustomer,
  DEFAULT_SENDER_REF,
  fakeIntake,
  inboundOf,
  messagesChange,
  metaBody,
  metaTime,
  queueWebhook,
  runWebhookHandler,
  textMessage,
} from './whatsapp-test-helpers.js';
// 11:00 in the shop on 1 Dec 2026.
const NOW = '2026-12-01T05:30:00.000Z';
const PRIYA_PHONE = '919003744120';
const PO_TEXT = 'Need 2 gold chains 22k, 20 g each';
describeDb('EP-12-S7, S10 inbound messages', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });
  async function setup(opts: { intake?: ReturnType<typeof fakeIntake> | ReturnType<typeof recordingLeadIntake> } = {}) {
    const shop = await notifyShop(pool, 'WhatsApp inbound shop');
    await addSenders(pool, shop.ctx);
    const fake = new FakeWhatsAppProvider();
    const intake = opts.intake ?? fakeIntake();
    const logs: string[] = [];
    const clock = manualClock(NOW);
    const job = whatsappWebhookJob({ pool, provider: fake, intake, optOutKeywords: ['STOP'], log: (l) => logs.push(l) });
    const priya = await addWaCustomer(pool, shop.ctx, { name: 'Priya Malhotra', phone: `+${PRIYA_PHONE}`, optedIn: true });
    const scheduler = makeScheduler(pool, clock, shop, [job]);
    /** Deliver `messages` in one webhook body and run the job. */
    const deliver = async (...messages: Array<Record<string, unknown>>) => {
      await queueWebhook(pool, shop.ctx, metaBody(messagesChange(...messages)), clock.now());
      await scheduler.tick();
    };
    const optedIn = async (customerId: string) =>
      (await pool.query<{ opted_in: boolean }>('select opted_in from customers where id = $1', [customerId])).rows[0].opted_in;
    const optOutAudits = async () =>
      (
        await pool.query(
          `select kind, actor_id, actor_name, actor_role, entity_type, entity_id, before_value, after_value, reason
             from audit_entries where shop_id = $1 and kind = 'customer_opted_out' order by at, id`,
          [shop.shopId],
        )
      ).rows;
    return { shop, fake, intake, logs, clock, job, priya, deliver, optedIn, optOutAudits };
  }
  describe('S7 store once and hand to lead intake', () => {
    it('AC1, AC5: one InboundMessage with provider id, phone, text, received at (UTC) and window end; handed over; the lead code kept', async () => {
      const s = await setup();
      await s.deliver(textMessage('wamid.S7.1', PRIYA_PHONE, PO_TEXT));
      expect(await inboundOf(pool, s.shop.ctx)).toEqual([
        {
          id: expect.any(String),
          provider_message_id: 'wamid.S7.1',
          sender_phone: '+919003744120',
          text: PO_TEXT,
          media_file_ids: [],
          received_at: new Date(NOW),
          window_ends_at: new Date('2026-12-02T05:30:00.000Z'),
          replied_to_outbound_id: null,
          handed_to_lead_code: 'LD-2026-301',
          opt_out: false,
          processed_at: new Date(NOW),
          dedupe_key: 'whatsapp:wamid.S7.1',
        },
      ]);
      expect((s.intake as ReturnType<typeof fakeIntake>).handoffs).toEqual([
        {
          inboundMessageId: 'wamid.S7.1',
          senderPhone: '+919003744120',
          text: PO_TEXT,
          mediaFileIds: [],
          notKeptNotes: [],
          repliedToOutboundCode: null,
          receivedAt: new Date(NOW),
        },
      ]);
      expect(s.logs.join('\n')).not.toContain('9003744120');
      expect(s.logs.join('\n')).not.toContain('gold chains');
    });
    it('the window ends 24 hours after the message was sent, also when the job runs late', async () => {
      const s = await setup();
      s.clock.advance(3 * 60 * 60 * 1000);
      await s.deliver(textMessage('wamid.S7.late', PRIYA_PHONE, PO_TEXT, { timestamp: metaTime('2026-12-01T05:00:00.000Z') }));
      const [row] = await inboundOf(pool, s.shop.ctx);
      expect(row.received_at).toEqual(new Date('2026-12-01T08:30:00.000Z'));
      expect(row.window_ends_at).toEqual(new Date('2026-12-02T05:00:00.000Z'));
    });
    it('AC2: the same message id delivered again stores no second row and does not call lead intake again', async () => {
      const s = await setup();
      await s.deliver(textMessage('wamid.S7.2', PRIYA_PHONE, PO_TEXT));
      s.clock.advance(60_000);
      // Meta's redelivery: another body (another entry), the same message id.
      await queueWebhook(pool, s.shop.ctx, metaBody(messagesChange(textMessage('wamid.S7.2', PRIYA_PHONE, PO_TEXT))), s.clock.now(), 'redelivery');
      await makeScheduler(pool, s.clock, s.shop, [s.job]).tick();
      expect((await inboundOf(pool, s.shop.ctx)).map((r) => [r.provider_message_id, r.handed_to_lead_code])).toEqual([
        ['wamid.S7.2', 'LD-2026-301'],
      ]);
      expect((s.intake as ReturnType<typeof fakeIntake>).handoffs).toHaveLength(1);
    });
    it('AC3: two workers on the same message id at the same moment give one InboundMessage and one handoff', async () => {
      const s = await setup();
      const body = metaBody(messagesChange(textMessage('wamid.S7.3', PRIYA_PHONE, PO_TEXT)));
      await releaseTogether([
        () => runWebhookHandler(pool, s.shop.ctx, s.job, body, new Date(NOW)),
        () => runWebhookHandler(pool, s.shop.ctx, s.job, body, new Date(NOW)),
      ]);
      expect(await inboundOf(pool, s.shop.ctx)).toHaveLength(1);
      expect((s.intake as ReturnType<typeof fakeIntake>).handoffs).toHaveLength(1);
    });
    it('AC4: a reply to the VIP Bridal broadcast carries the replied-to OutboundMessage', async () => {
      const s = await setup();
      await addTemplate(pool, s.shop.ctx, { name: 'vip_bridal', purpose: 'broadcast', body: 'Our new bridal collection is in, {{1}}.' }, s.fake);
      const sent = await sendTemplateMessage(
        { pool, provider: s.fake, clock: s.clock, defaultSenderRef: DEFAULT_SENDER_REF, log: () => {} },
        s.shop.ctx,
        {
          templateName: 'vip_bridal',
          recipient: { type: 'customer', id: s.priya.id },
          params: ['Priya'],
          source: { kind: 'broadcast', id: 'BC-2026-0007', requestedByUserId: s.shop.rajesh.id },
        },
      );
      if (sent.status !== 'sent') throw new Error('broadcast not sent');
      await s.deliver(textMessage('wamid.S7.4', PRIYA_PHONE, 'Can I see the choker?', { context: { from: '919800000001', id: sent.providerMessageId } }));
      expect((s.intake as ReturnType<typeof fakeIntake>).handoffs.map((h) => h.repliedToOutboundCode)).toEqual([sent.messageId]);
      const [row] = await inboundOf(pool, s.shop.ctx);
      const outbound = await pool.query<{ id: string }>('select id from whatsapp_outbound_messages where shop_id = $1 and code = $2', [
        s.shop.shopId,
        sent.messageId,
      ]);
      expect(row.replied_to_outbound_id).toBe(outbound.rows[0].id);
    });
    it('a lead intake failure rolls the job back; the retry stores one row and hands over once', async () => {
      const s = await setup();
      const intake = s.intake as ReturnType<typeof fakeIntake>;
      intake.failNext();
      await s.deliver(textMessage('wamid.S7.5', PRIYA_PHONE, PO_TEXT));
      expect(await inboundOf(pool, s.shop.ctx)).toEqual([]);
      s.clock.advance(60_000);
      await makeScheduler(pool, s.clock, s.shop, [s.job]).tick();
      expect((await inboundOf(pool, s.shop.ctx)).map((r) => r.handed_to_lead_code)).toEqual(['LD-2026-301']);
      expect(intake.handoffs).toHaveLength(1);
    });
    it('until EP-29, the recording intake keeps the handoff, makes no lead and logs no phone or text', async () => {
      const lines: string[] = [];
      const intake = recordingLeadIntake((l) => lines.push(l));
      const s = await setup({ intake });
      await s.deliver(textMessage('wamid.S7.6', PRIYA_PHONE, PO_TEXT));
      const [row] = await inboundOf(pool, s.shop.ctx);
      expect([row.handed_to_lead_code, row.processed_at]).toEqual([null, new Date(NOW)]);
      expect(intake.handoffs.map((h) => h.inboundMessageId)).toEqual(['wamid.S7.6']);
      expect(lines).toEqual(['[whatsapp] message wamid.S7.6 recorded for lead intake (no lead until EP-29)']);
    });
  });
  describe('S10 opt-out keyword', () => {
    it('AC1, S7 AC6: STOP from Priya switches her consent off as System (WhatsApp intake), audited once; not handed to lead intake', async () => {
      const s = await setup();
      await s.deliver(textMessage('wamid.S10.1', PRIYA_PHONE, 'STOP'));
      expect(await s.optedIn(s.priya.id)).toBe(false);
      const events = await pool.query('select kind, source, recorded_by, at from consent_events where shop_id = $1 and customer_id = $2', [
        s.shop.shopId,
        s.priya.id,
      ]);
      expect(events.rows).toEqual([{ kind: 'opt_out', source: 'whatsapp_reply', recorded_by: null, at: new Date(NOW) }]);
      expect(await s.optOutAudits()).toEqual([
        {
          kind: 'customer_opted_out',
          actor_id: null,
          actor_name: 'WhatsApp intake',
          actor_role: 'system',
          entity_type: 'customer',
          entity_id: s.priya.code,
          before_value: { optedIn: true },
          after_value: { optedIn: false, consentSource: 'whatsapp_reply' },
          reason: 'Opt-out keyword received in WhatsApp message wamid.S10.1',
        },
      ]);
      const [row] = await inboundOf(pool, s.shop.ctx);
      expect([row.opt_out, row.handed_to_lead_code, row.text]).toEqual([true, null, 'STOP']);
      expect((s.intake as ReturnType<typeof fakeIntake>).handoffs).toEqual([]);
    });
    it('AC2: once her consent is off, a wish to Priya is refused and nothing is sent', async () => {
      const s = await setup();
      await addTemplate(pool, s.shop.ctx, { name: 'wish_greeting', purpose: 'wish', body: 'Warm wishes {{1}} from all of us at JGD.' }, s.fake);
      await s.deliver(textMessage('wamid.S10.2', PRIYA_PHONE, 'STOP'));
      const result = await sendTemplateMessage(
        { pool, provider: s.fake, clock: s.clock, defaultSenderRef: DEFAULT_SENDER_REF, log: () => {} },
        s.shop.ctx,
        { templateName: 'wish_greeting', recipient: { type: 'customer', id: s.priya.id }, params: ['Priya'], source: { kind: 'wish', id: 'WS-1' } },
      );
      expect(result).toEqual({ status: 'refused', reason: 'consent_off', message: CONSENT_OFF });
      expect(s.fake.calls).toEqual([]);
    });
    it('AC3: " stop " and "Stop" are the keyword; "please don\'t stop the order" goes to lead intake', async () => {
      const s = await setup();
      const asha = await addWaCustomer(pool, s.shop.ctx, { name: 'Asha Iyer', phone: '+919003744121', optedIn: true });
      const meena = await addWaCustomer(pool, s.shop.ctx, { name: 'Meena Rao', phone: '+919003744122', optedIn: true });
      await s.deliver(
        textMessage('wamid.S10.3a', '919003744121', ' stop '),
        textMessage('wamid.S10.3b', '919003744122', 'Stop'),
        textMessage('wamid.S10.3c', PRIYA_PHONE, "please don't stop the order"),
      );
      expect([await s.optedIn(asha.id), await s.optedIn(meena.id), await s.optedIn(s.priya.id)]).toEqual([false, false, true]);
      expect((s.intake as ReturnType<typeof fakeIntake>).handoffs.map((h) => h.text)).toEqual(["please don't stop the order"]);
      expect((await s.optOutAudits()).map((a) => a.entity_id).sort()).toEqual([asha.code, meena.code].sort());
    });
    it('AC4: the keyword from a phone no customer has is stored and changes no consent', async () => {
      const s = await setup();
      await s.deliver(textMessage('wamid.S10.4', '919811100000', 'STOP'));
      expect((await inboundOf(pool, s.shop.ctx)).map((r) => [r.sender_phone, r.opt_out])).toEqual([['+919811100000', true]]);
      expect((await pool.query('select 1 from consent_events where shop_id = $1', [s.shop.shopId])).rows).toEqual([]);
      expect(await s.optOutAudits()).toEqual([]);
      expect(await s.optedIn(s.priya.id)).toBe(true);
      expect((s.intake as ReturnType<typeof fakeIntake>).handoffs).toEqual([]);
    });
    it('AC5: a second STOP changes nothing and writes no second audit entry', async () => {
      const s = await setup();
      await s.deliver(textMessage('wamid.S10.5a', PRIYA_PHONE, 'STOP'));
      s.clock.advance(3600_000);
      await s.deliver(textMessage('wamid.S10.5b', PRIYA_PHONE, 'STOP'));
      expect(await s.optOutAudits()).toHaveLength(1);
      expect((await pool.query('select 1 from consent_events where shop_id = $1', [s.shop.shopId])).rows).toHaveLength(1);
      expect(await inboundOf(pool, s.shop.ctx)).toHaveLength(2);
    });
    it('the keyword list comes from configuration', async () => {
      const s = await setup();
      const job = whatsappWebhookJob({ pool, provider: s.fake, intake: s.intake, optOutKeywords: ['STOP', 'UNSUBSCRIBE'], log: () => {} });
      await runWebhookHandler(pool, s.shop.ctx, job, metaBody(messagesChange(textMessage('wamid.S10.6', PRIYA_PHONE, 'unsubscribe'))), new Date(NOW));
      expect(await s.optedIn(s.priya.id)).toBe(false);
    });
  });
});
