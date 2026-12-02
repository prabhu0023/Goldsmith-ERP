/**
 * The EP-11 hand-off (EP-11-S13 with EP-12-S3 AC5, S12 AC1, AC2, AC3): a whatsapp notice runs
 * through notifyDeliverJob, whatsAppNotificationSender and the outbound service to a
 * FakeWhatsAppProvider. The OutboundMessage names the notice as source and is keyed
 * notify:<code>; a timeout then a success gives one sent message; the last failed attempt goes
 * to the alerting hook once.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createNotifications } from '../../src/notifications/notification-store.js';
import { notifyDeliverJob } from '../../src/notifications/notify-deliver.js';
import { StubEmailSender } from '../../src/notifications/email-sender.js';
import { type OutboundFailure, whatsAppNotificationSender } from '../../src/whatsapp/outbound.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { inTx, notificationsOf, notifyShop, setSettings } from '../notifications/notify-test-helpers.js';
import { FakeWhatsAppProvider } from './fake-provider.js';
import { addSenders, addTemplate, DEFAULT_SENDER_REF, outboundOf } from './whatsapp-test-helpers.js';
const DAY = '2026-11-21T06:00:00.000Z'; // 11:30 in the shop
const MISMATCH = { batchId: 'BATCH-2026-044', karigarName: 'Mahesh Soni', shortMg: 1380, actualG: 4471620, expectedG: 4473000 };
// The Meta template carries the notice's variables in order of first use: text, then body.
const MISMATCH_BODY = '{{1}} will not weigh up · {{2}} mg short\n{{3}} · {{4}} g vs {{5}} g expected';
describeDb('EP-11 notices through the EP-12 sender', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(6);
  });
  afterAll(async () => {
    await pool.end();
  });
  async function setup() {
    const shop = await notifyShop(pool, 'WhatsApp hand-off shop');
    await setSettings(pool, shop, 'notify_whatsapp = true, notify_app = true, notify_email = false');
    await addSenders(pool, shop.ctx);
    const fake = new FakeWhatsAppProvider();
    await addTemplate(pool, shop.ctx, { name: 'jgd_parcel_mismatch', body: MISMATCH_BODY }, fake);
    const clock = manualClock(DAY);
    const failures: OutboundFailure[] = [];
    const sender = whatsAppNotificationSender({
      pool,
      provider: fake,
      clock,
      defaultSenderRef: DEFAULT_SENDER_REF,
      log: () => {},
      reportFailure: (f) => {
        failures.push(f);
      },
    });
    const job = notifyDeliverJob({ pool, email: new StubEmailSender(() => {}), whatsapp: sender, reportDeliveryFailure: () => {}, log: () => {} });
    const tick = () => makeScheduler(pool, clock, shop, [job], { leaseMs: 60_000 }).tick();
    await inTx(pool, (tx) =>
      createNotifications(tx, shop.ctx, {
        sourceKey: 'evt-handoff',
        sourceEventName: 'Parcel stopped (mismatch or raised problem)',
        kind: 'parcel_mismatch',
        entityType: 'parcel',
        entityId: 'BATCH-2026-044',
        variables: MISMATCH,
        recipients: [shop.sanjay.id],
        at: clock.now(),
      }),
    );
    const notice = async () => (await notificationsOf(pool, shop)).find((r) => r.channel === 'whatsapp');
    return { shop, fake, clock, failures, tick, notice };
  }
  it('S3 AC5, S12 AC1, AC2: a timeout fails the first message and EP-11 retries; the retry with the same key sends one', async () => {
    const { shop, fake, clock, failures, tick, notice } = await setup();
    fake.failNext({ kind: 'timeout' });
    await tick();
    const queued = await notice();
    expect(queued).toMatchObject({ status: 'queued', attempts: 1 });
    expect(queued?.last_error).toContain('timeout');
    expect(failures).toEqual([]);
    clock.advance(30_000);
    await tick();
    const sent = await notice();
    expect(sent).toMatchObject({ status: 'sent', attempts: 2 });
    const rows = await outboundOf(pool, shop.ctx);
    expect(rows.map((r) => [r.status, r.failure_reason, r.idempotency_key, r.source_kind, r.source_id])).toEqual([
      ['failed', 'timeout', `notify:${sent?.code}`, 'notification', sent?.code],
      ['sent', null, `notify:${sent?.code}`, 'notification', sent?.code],
    ]);
    // The receipt for the provider id finds both rows (EP-12-S9 AC4).
    expect(sent?.provider_message_id).toBe(rows[1].provider_message_id);
    expect(fake.delivered).toEqual([
      expect.objectContaining({
        to: '+919841033333',
        templateName: 'jgd_parcel_mismatch',
        text: 'BATCH-2026-044 will not weigh up · 138 mg short\nMahesh Soni · 447.1620 g vs 447.3000 g expected',
      }),
    ]);
    expect(fake.calls.map((c) => (c.kind === 'template' ? c.params : []))).toEqual([
      ['BATCH-2026-044', '138', 'Mahesh Soni', '447.1620', '447.3000'],
      ['BATCH-2026-044', '138', 'Mahesh Soni', '447.1620', '447.3000'],
    ]);
  });
  it('S12 AC3: only the last failed attempt goes to the alerting hook', async () => {
    const { shop, fake, clock, failures, tick, notice } = await setup();
    fake.failNext({ kind: 'timeout' }, { kind: 'timeout' }, { kind: 'timeout' }, { kind: 'timeout' }, { kind: 'timeout' });
    for (let attempt = 1; attempt <= 5; attempt++) {
      await tick();
      clock.advance(3600_000);
    }
    expect(fake.calls).toHaveLength(5);
    expect((await notice())?.status).toBe('failed');
    const rows = await outboundOf(pool, shop.ctx);
    expect(rows.map((r) => r.status)).toEqual(['failed', 'failed', 'failed', 'failed', 'failed']);
    expect(failures).toEqual([{ shopId: shop.shopId, messageId: rows[4].code, templateName: 'jgd_parcel_mismatch', errorCode: 'timeout' }]);
  });
  it('a notice whose template is not approved is refused, recorded by EP-11 and retried', async () => {
    const { shop, fake, tick, notice } = await setup();
    await pool.query("update whatsapp_templates set status = 'pending' where shop_id = $1", [shop.shopId]);
    await tick();
    expect(fake.calls).toEqual([]);
    expect((await notice())?.last_error).toBe('The WhatsApp template jgd_parcel_mismatch is not approved yet, so this message was not sent.');
    expect(await outboundOf(pool, shop.ctx)).toEqual([]);
  });
});
