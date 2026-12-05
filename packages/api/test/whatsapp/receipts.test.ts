/**
 * Receipts and template status updates through the whatsapp-webhook job (EP-12-S9, S12 AC4,
 * S2 AC2/AC3), and Read Message status after receipts arrive through the signed webhook on the
 * real app (S9 AC5, epic acceptance criterion 6). FakeWhatsAppProvider only.
 */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StubEmailSender } from '../../src/notifications/email-sender.js';
import { createNotifications } from '../../src/notifications/notification-store.js';
import { notifyDeliverJob } from '../../src/notifications/notify-deliver.js';
import { whatsappWebhookJob } from '../../src/whatsapp/inbound.js';
import { type OutboundDeps, type OutboundFailure, sendTemplateMessage, whatsAppNotificationSender } from '../../src/whatsapp/outbound.js';
import { UNKNOWN_RECEIPT } from '../../src/whatsapp/receipts.js';
import { webhookSignature } from '../../src/whatsapp/webhook-router.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { inTx, notificationsOf, notifyShop, setSettings } from '../notifications/notify-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { FakeWhatsAppProvider } from './fake-provider.js';
import {
  addSenders,
  addTemplate,
  addWaCustomer,
  DEFAULT_SENDER_REF,
  fakeIntake,
  inboundOf,
  metaBody,
  outboundOf,
  queueWebhook,
  receipt,
  statusesChange,
  templateChange,
  textMessage,
} from './whatsapp-test-helpers.js';
const NOW = '2026-12-01T05:30:00.000Z';
const DELIVERED_AT = '2026-12-01T05:30:04.000Z';
const READ_AT = '2026-12-01T05:41:10.000Z';
describeDb('EP-12-S9 receipts through the webhook job', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });
  async function setup() {
    const shop = await notifyShop(pool, 'WhatsApp receipts shop');
    await addSenders(pool, shop.ctx);
    const fake = new FakeWhatsAppProvider();
    await addTemplate(pool, shop.ctx, { name: 'jgd_lead_late', body: '{{1}} ({{2}}) passed its {{3}}-hour timer' }, fake);
    await addTemplate(pool, shop.ctx, { name: 'vip_bridal', purpose: 'broadcast', body: 'Our new bridal collection is in, {{1}}.' }, fake);
    const clock = manualClock(NOW);
    const logs: string[] = [];
    const failures: OutboundFailure[] = [];
    const reportFailure = (f: OutboundFailure) => {
      failures.push(f);
    };
    const deps: OutboundDeps = { pool, provider: fake, clock, defaultSenderRef: DEFAULT_SENDER_REF, log: () => {}, reportFailure };
    const job = whatsappWebhookJob({ pool, provider: fake, intake: fakeIntake(), optOutKeywords: ['STOP'], reportFailure, log: (l) => logs.push(l) });
    const apply = async (...changes: Parameters<typeof metaBody>) => {
      await queueWebhook(pool, shop.ctx, metaBody(...changes), clock.now());
      await makeScheduler(pool, clock, shop, [job]).tick();
    };
    const toSanjay = async () => {
      const sent = await sendTemplateMessage(deps, shop.ctx, {
        templateName: 'jgd_lead_late',
        recipient: { type: 'user', id: shop.sanjay.id },
        params: ['Bridal set', 'LD-2026-214', '4'],
        source: { kind: 'notification', id: 'NT-2026-00044' },
      });
      if (sent.status !== 'sent') throw new Error('send failed');
      return sent;
    };
    const times = async (code: string) =>
      (
        await pool.query<{ status: string; delivered_at: Date | null; read_at: Date | null; failure_reason: string | null }>(
          'select status, delivered_at, read_at, failure_reason from whatsapp_outbound_messages where shop_id = $1 and code = $2',
          [shop.shopId, code],
        )
      ).rows[0];
    return { shop, fake, clock, logs, failures, deps, job, apply, toSanjay, times };
  }
  it('AC1, epic AC6: delivered then read leaves the message to Sanjay read, with delivered at and read at', async () => {
    const s = await setup();
    const sent = await s.toSanjay();
    await s.apply(statusesChange(receipt(sent.providerMessageId, 'delivered', DELIVERED_AT)));
    expect(await s.times(sent.messageId)).toEqual({ status: 'delivered', delivered_at: new Date(DELIVERED_AT), read_at: null, failure_reason: null });
    s.clock.advance(60_000);
    await s.apply(statusesChange(receipt(sent.providerMessageId, 'read', READ_AT)));
    expect(await s.times(sent.messageId)).toEqual({
      status: 'read',
      delivered_at: new Date(DELIVERED_AT),
      read_at: new Date(READ_AT),
      failure_reason: null,
    });
  });
  it('AC2: a read receipt before the delivered one ends read and never moves back', async () => {
    const s = await setup();
    const sent = await s.toSanjay();
    await s.apply(statusesChange(receipt(sent.providerMessageId, 'read', READ_AT), receipt(sent.providerMessageId, 'delivered', DELIVERED_AT)));
    expect(await s.times(sent.messageId)).toEqual({ status: 'read', delivered_at: new Date(READ_AT), read_at: new Date(READ_AT), failure_reason: null });
  });
  it('AC3, S12 AC4: a failed receipt for a broadcast message keeps the reason naming the template and is reported once, without personal data', async () => {
    const s = await setup();
    const priya = await addWaCustomer(pool, s.shop.ctx, { name: 'Priya Malhotra', phone: '+919003744120', optedIn: true });
    const sent = await sendTemplateMessage(s.deps, s.shop.ctx, {
      templateName: 'vip_bridal',
      recipient: { type: 'customer', id: priya.id },
      params: ['Priya'],
      source: { kind: 'broadcast', id: 'BC-2026-0007', requestedByUserId: s.shop.rajesh.id },
    });
    if (sent.status !== 'sent') throw new Error('send failed');
    const failed = receipt(sent.providerMessageId, 'failed', DELIVERED_AT, {
      recipient_id: '919003744120',
      errors: [{ code: 131026, title: 'Message undeliverable', message: 'Message undeliverable to +91 90037 44120' }],
    });
    await s.apply(statusesChange(failed));
    s.clock.advance(60_000);
    await s.apply(statusesChange({ ...failed, timestamp: '1764568000' }));
    const row = await s.times(sent.messageId);
    expect(row.status).toBe('failed');
    expect(row.failure_reason).toMatch(/^The WhatsApp template vip_bridal was not delivered \(provider error 131026\): Message undeliverable to /);
    expect(row.failure_reason).not.toContain('44120');
    expect(s.failures).toEqual([{ shopId: s.shop.shopId, messageId: sent.messageId, templateName: 'vip_bridal', errorCode: '131026' }]);
    // A late delivered receipt does not bring a failed message back.
    await s.apply(statusesChange(receipt(sent.providerMessageId, 'delivered', READ_AT)));
    expect((await s.times(sent.messageId)).status).toBe('failed');
  });
  it('EP-34-S11: a message sent for a broadcast passes its receipts on to the recipient row, forward only', async () => {
    const s = await setup();
    const priya = await addWaCustomer(pool, s.shop.ctx, { name: 'Priya Malhotra', phone: '+919003744121', optedIn: true });
    const broadcast = await pool.query<{ id: string }>(
      `insert into broadcasts (shop_id, code, audience, message, status) values ($1, 'BC-2026-0008', 'VIP Bridal', 'Hello', 'sending') returning id`,
      [s.shop.shopId],
    );
    const sent = await sendTemplateMessage(s.deps, s.shop.ctx, {
      templateName: 'vip_bridal',
      recipient: { type: 'customer', id: priya.id },
      params: ['Priya'],
      source: { kind: 'broadcast', id: 'BC-2026-0008', requestedByUserId: s.shop.rajesh.id },
    });
    if (sent.status !== 'sent') throw new Error('send failed');
    await pool.query(
      `insert into broadcast_recipients (shop_id, broadcast_id, customer_id, send_status, provider_message_id) values ($1, $2, $3, 'sent', $4)`,
      [s.shop.shopId, broadcast.rows[0].id, priya.id, sent.providerMessageId],
    );
    const recipient = async () =>
      (
        await pool.query(
          'select send_status, delivered_at, opened_at, skip_reason from broadcast_recipients where shop_id = $1 and provider_message_id = $2',
          [s.shop.shopId, sent.providerMessageId],
        )
      ).rows[0];
    await s.apply(statusesChange(receipt(sent.providerMessageId, 'read', READ_AT)));
    expect(await recipient()).toEqual({ send_status: 'read', delivered_at: new Date(READ_AT), opened_at: new Date(READ_AT), skip_reason: null });
    await s.apply(statusesChange(receipt(sent.providerMessageId, 'delivered', DELIVERED_AT)));
    expect((await recipient()).send_status).toBe('read');
  });
  it('AC4: a message sent for an EP-11 notice passes its receipts on to that notice', async () => {
    const s = await setup();
    await setSettings(pool, s.shop, 'notify_whatsapp = true, notify_app = true, notify_email = false');
    await addTemplate(pool, s.shop.ctx, { name: 'jgd_parcel_mismatch', body: '{{1}} will not weigh up · {{2}} mg short\n{{3}} · {{4}} g vs {{5}} g expected' }, s.fake);
    await inTx(pool, (tx) =>
      createNotifications(tx, s.shop.ctx, {
        sourceKey: 'evt-receipts',
        sourceEventName: 'Parcel stopped (mismatch or raised problem)',
        kind: 'parcel_mismatch',
        entityType: 'parcel',
        entityId: 'BATCH-2026-044',
        variables: { batchId: 'BATCH-2026-044', karigarName: 'Mahesh Soni', shortMg: 1380, actualG: 4471620, expectedG: 4473000 },
        recipients: [s.shop.sanjay.id],
        at: s.clock.now(),
      }),
    );
    const deliver = notifyDeliverJob({ pool, email: new StubEmailSender(() => {}), whatsapp: whatsAppNotificationSender(s.deps), log: () => {} });
    await makeScheduler(pool, s.clock, s.shop, [deliver]).tick();
    const notice = async () => (await notificationsOf(pool, s.shop)).find((r) => r.channel === 'whatsapp');
    const sent = await notice();
    expect(sent?.status).toBe('sent');
    const providerId = sent?.provider_message_id ?? '';
    await s.apply(statusesChange(receipt(providerId, 'delivered', DELIVERED_AT)));
    expect((await notice())?.status).toBe('delivered');
    await s.apply(statusesChange(receipt(providerId, 'read', READ_AT)));
    expect(await notice()).toMatchObject({ status: 'read', read_at: new Date(READ_AT) });
    expect((await outboundOf(pool, s.shop.ctx)).map((r) => [r.source_kind, r.status])).toEqual([['notification', 'read']]);
  });
  it('a receipt status this code does not apply (e.g. deleted) is ignored; the message in the same body is still stored', async () => {
    const s = await setup();
    const sent = await s.toSanjay();
    await s.apply({
      field: 'messages',
      value: {
        messages: [textMessage('wamid.S9.mixed', '919003744120', 'Is my ring ready?')],
        statuses: [receipt(sent.providerMessageId, 'deleted', DELIVERED_AT), receipt(sent.providerMessageId, 'delivered', DELIVERED_AT)],
      },
    });
    expect(await s.times(sent.messageId)).toMatchObject({ status: 'delivered', delivered_at: new Date(DELIVERED_AT) });
    expect((await inboundOf(pool, s.shop.ctx)).map((r) => r.provider_message_id)).toEqual(['wamid.S9.mixed']);
    expect(s.logs).toContain('[whatsapp] receipt with a status this code does not apply ignored');
  });
  it('AC6: a receipt for an unknown provider id is ignored and logged without phone or text', async () => {
    const s = await setup();
    const sent = await s.toSanjay();
    await s.apply(statusesChange(receipt('wamid.unknown.1', 'delivered', DELIVERED_AT, { recipient_id: '919841033333' })));
    expect(s.logs).toContain(`${UNKNOWN_RECEIPT} (delivered)`);
    expect(s.logs.join('\n')).not.toMatch(/98410|33333|wamid\.unknown/);
    expect((await s.times(sent.messageId)).status).toBe('sent');
    expect(s.failures).toEqual([]);
  });
  describe('S2 AC2, AC3: provider template status updates', () => {
    const templateRows = async (shopId: string) =>
      (
        await pool.query(
          'select name, status, rejection_reason, updated_at from whatsapp_templates where shop_id = $1 and name in ($2, $3) order by name',
          [shopId, 'edit_token', 'wish_birthday'],
        )
      ).rows;
    it('approved sets the status and updated at from the server clock; rejected keeps the reason; both audited as System', async () => {
      const s = await setup();
      await addTemplate(pool, s.shop.ctx, { name: 'edit_token', purpose: 'edit_token', body: 'JGD: confirm edit to {{1}}. Token {{2}}', status: 'pending' });
      await addTemplate(pool, s.shop.ctx, { name: 'wish_birthday', purpose: 'wish', body: 'Happy birthday {{1}} from JGD.', status: 'pending' });
      s.clock.set('2026-12-03T04:00:00.000Z');
      await s.apply(
        templateChange('APPROVED', 'tpl-edit_token', 'edit_token'),
        templateChange('REJECTED', 'tpl-wish_birthday', 'wish_birthday', 'INVALID_FORMAT'),
        templateChange('PENDING_DELETION', 'tpl-jgd_lead_late', 'jgd_lead_late'),
      );
      expect(await templateRows(s.shop.shopId)).toEqual([
        { name: 'edit_token', status: 'approved', rejection_reason: null, updated_at: new Date('2026-12-03T04:00:00.000Z') },
        { name: 'wish_birthday', status: 'rejected', rejection_reason: 'INVALID_FORMAT', updated_at: new Date('2026-12-03T04:00:00.000Z') },
      ]);
      const audits = await pool.query(
        `select entity_id, actor_name, before_value, after_value from audit_entries
          where shop_id = $1 and kind = 'whatsapp_template_status_changed' order by entity_id`,
        [s.shop.shopId],
      );
      expect(audits.rows.map((a) => [a.entity_id, a.actor_name, a.before_value?.status, a.after_value?.status])).toEqual([
        ['edit_token', 'WhatsApp intake', 'pending', 'approved'],
        ['wish_birthday', 'WhatsApp intake', 'pending', 'rejected'],
      ]);
      // Other events change nothing.
      expect((await pool.query("select status from whatsapp_templates where shop_id = $1 and name = 'jgd_lead_late'", [s.shop.shopId])).rows).toEqual([
        { status: 'approved' },
      ]);
    });
  });
});
describeDb('EP-12-S9 AC5 Read Message status after signed receipts', () => {
  const APP_SECRET = 'test-app-secret-receipts';
  const fake = new FakeWhatsAppProvider();
  let h: UsersHarness;
  beforeAll(async () => {
    h = await startUsersHarness({ whatsapp: { provider: fake, webhook: { appSecret: APP_SECRET, verifyToken: 'verify-receipts', log: () => {} } } });
    await addSenders(h.pool, h.shop);
    await addTemplate(h.pool, h.shop, { name: 'vip_bridal', purpose: 'broadcast', body: 'Our new bridal collection is in, {{1}}.' }, fake);
    await addTemplate(h.pool, h.shop, { name: 'jgd_lead_late', body: '{{1}} ({{2}}) passed its {{3}}-hour timer' }, fake);
  });
  afterAll(async () => {
    await h?.close();
  });
  it('Rajesh (Staff) sees his broadcast send as read; a message he did not send is forbidden; Sanjay (Owner) sees any', async () => {
    const clock = manualClock(SERVER_NOW);
    const deps = { pool: h.pool, provider: fake, clock, defaultSenderRef: DEFAULT_SENDER_REF, log: () => {} };
    const priya = await addWaCustomer(h.pool, h.shop, { name: 'Priya Malhotra', phone: '+919003744120', optedIn: true });
    const broadcast = await sendTemplateMessage(deps, h.shop, {
      templateName: 'vip_bridal',
      recipient: { type: 'customer', id: priya.id },
      params: ['Priya'],
      source: { kind: 'broadcast', id: 'BC-2026-0007', requestedByUserId: h.userId },
    });
    const alert = await sendTemplateMessage(deps, h.shop, {
      templateName: 'jgd_lead_late',
      recipient: { type: 'user', id: h.ownerId },
      params: ['Bridal set', 'LD-2026-214', '4'],
      source: { kind: 'notification', id: 'NT-2026-00044' },
    });
    if (broadcast.status !== 'sent' || alert.status !== 'sent') throw new Error('setup sends failed');
    const raw = JSON.stringify(
      metaBody(
        statusesChange(
          receipt(broadcast.providerMessageId, 'delivered', '2026-11-21T10:00:05.000Z'),
          receipt(broadcast.providerMessageId, 'read', '2026-11-21T10:02:00.000Z'),
          receipt(alert.providerMessageId, 'delivered', '2026-11-21T10:00:06.000Z'),
        ),
      ),
    );
    const res = await fetch(`${h.base}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': webhookSignature(APP_SECRET, raw) },
      body: raw,
    });
    expect(res.status).toBe(200);
    const job = whatsappWebhookJob({ pool: h.pool, provider: fake, intake: fakeIntake(), optOutKeywords: ['STOP'], log: () => {} });
    await makeScheduler(h.pool, clock, h.shop, [job]).tick();
    const own = await h.call('readWhatsAppMessageStatus', { id: broadcast.messageId }, { session: h.session });
    expect(own).toEqual({
      status: 200,
      body: {
        ok: true,
        message: {
          id: broadcast.messageId,
          templateName: 'vip_bridal',
          session: false,
          recipientType: 'customer',
          status: 'read',
          sentAt: SERVER_NOW.toISOString(),
          deliveredAt: '2026-11-21T10:00:05.000Z',
          readAt: '2026-11-21T10:02:00.000Z',
          failureReason: null,
        },
      },
    });
    const other = await h.call('readWhatsAppMessageStatus', { id: alert.messageId }, { session: h.session });
    expect(other).toEqual({ status: 403, body: { code: 'forbidden', message: "Only the owner can see this message's status." } });
    const owner = await h.asOwner('readWhatsAppMessageStatus', { id: alert.messageId });
    expect(owner.body).toMatchObject({ ok: true, message: { status: 'delivered', deliveredAt: '2026-11-21T10:00:06.000Z' } });
  });
});
