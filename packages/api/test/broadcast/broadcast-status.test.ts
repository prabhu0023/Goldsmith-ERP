/**
 * Delivered, opened, replied and failed counts of a broadcast (EP-34-S11): receipts arrive through
 * the whatsapp-webhook job and move the recipient rows forward only; Read Broadcast status counts
 * them on the server. FakeWhatsAppProvider only.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { whatsappWebhookJob } from '../../src/whatsapp/inbound.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addLead, makeScheduler } from '../jobs/job-test-helpers.js';
import { fakeIntake, metaBody, queueWebhook, receipt, statusesChange } from '../whatsapp/whatsapp-test-helpers.js';
import {
  addGroup,
  type BroadcastClockHarness,
  broadcastOf,
  ledgerForOptedIn,
  recipientsOf,
  runBroadcastJobs,
  startBroadcastClockHarness,
  storeBroadcastTemplates,
} from './broadcast-test-helpers.js';

const DELIVERED_AT = '2026-03-14T06:00:10.000Z';
const READ_AT = '2026-03-14T06:05:00.000Z';

describeDb('Broadcast status (EP-34-S11)', () => {
  let h: BroadcastClockHarness;
  let code: string;
  let ids: string[];
  const status = async (id = code, session = h.session) => h.call('readBroadcastStatus', { broadcastId: id }, { session });
  const apply = async (...statuses: Array<Record<string, unknown>>) => {
    await queueWebhook(h.pool, h.shop, metaBody(statusesChange(...statuses)), h.clock.now(), `r-${Math.random()}`);
    const job = whatsappWebhookJob({ pool: h.pool, provider: h.fake, intake: fakeIntake(), optOutKeywords: ['STOP'], log: () => {} });
    await makeScheduler(h.pool, h.clock, h.shop, [job]).tick();
  };
  beforeAll(async () => {
    h = await startBroadcastClockHarness();
    await storeBroadcastTemplates(h, 'approved', h.fake);
    await addGroup(h, 'VIP Bridal', { optedIn: 6, notOptedIn: 2 });
    await ledgerForOptedIn(h);
    const created = await h.asStaff('createBroadcastDraft', { audience: 'VIP Bridal', templateId: 'new' });
    code = created.body.id as string;
    expect((await h.asStaff('sendBroadcast', { broadcastId: code, version: 1 }, 'status-key')).status).toBe(200);
    await runBroadcastJobs(h);
    ids = (await recipientsOf(h, code)).map((r) => r.provider_message_id as string);
  }, 60_000);
  afterAll(async () => {
    await h?.close();
  });

  it('after the send: 6 sent, nothing delivered, opened, replied or failed yet', async () => {
    expect(ids).toHaveLength(6);
    expect((await status()).body).toEqual({
      ok: true,
      status: 'sent',
      recipientCount: 6,
      skippedCount: 2,
      sent: 6,
      delivered: 0,
      opened: 0,
      replied: 0,
      failed: 0,
      failedReasons: [],
      replies: [],
    });
  });

  it('AC1, AC3, AC4: delivered and read counts from receipts, a read before its delivered fills delivered, a failure counts apart with its reason', async () => {
    await apply(receipt(ids[0], 'delivered', DELIVERED_AT), receipt(ids[1], 'delivered', DELIVERED_AT), receipt(ids[2], 'delivered', DELIVERED_AT));
    await apply(receipt(ids[0], 'read', READ_AT), receipt(ids[3], 'read', READ_AT));
    await apply(receipt(ids[4], 'failed', DELIVERED_AT, { errors: [{ code: 131026, title: 'Message undeliverable', message: 'recipient not on WhatsApp' }] }));
    const body = (await status()).body;
    expect(body).toMatchObject({ sent: 5, delivered: 4, opened: 2, failed: 1 });
    expect(body.failedReasons).toEqual([{ reason: 'recipient not on WhatsApp', count: 1 }]);
    const rows = await h.pool.query(
      `select provider_message_id, send_status, delivered_at, opened_at from broadcast_recipients where shop_id = $1 and provider_message_id = any($2) order by provider_message_id`,
      [h.shop.shopId, [ids[0], ids[3]]],
    );
    const byId = Object.fromEntries(rows.rows.map((r) => [r.provider_message_id, r]));
    expect(byId[ids[0]]).toMatchObject({ send_status: 'read', delivered_at: new Date(DELIVERED_AT), opened_at: new Date(READ_AT) });
    expect(byId[ids[3]]).toMatchObject({ send_status: 'read', delivered_at: new Date(READ_AT), opened_at: new Date(READ_AT) });
  });

  it('AC4: late and repeated receipts never move a count backwards', async () => {
    const before = (await status()).body;
    await apply(receipt(ids[0], 'delivered', '2026-03-14T06:10:00.000Z'), receipt(ids[0], 'sent', '2026-03-14T06:10:00.000Z'), receipt(ids[4], 'delivered', '2026-03-14T06:10:00.000Z'));
    expect((await status()).body).toEqual(before);
  });

  it('AC2: replies are counted and listed with the customer and the lead; AC5: a read later reflects what is stored', async () => {
    const lead = await addLead(h.pool, h.shop, { code: 'LD-2026-901', arrivedAt: '2026-03-14T06:30:00Z' });
    const rows = await h.pool.query<{ id: string; code: string; name: string }>(
      `select r.id, c.code, c.name from broadcast_recipients r join customers c on c.id = r.customer_id join broadcasts b on b.id = r.broadcast_id
        where r.shop_id = $1 and b.code = $2 order by c.code limit 2`,
      [h.shop.shopId, code],
    );
    await h.pool.query(`update broadcast_recipients set replied_at = '2026-03-14T06:30:00Z', lead_id = $2 where id = $1`, [rows.rows[0].id, lead]);
    await h.pool.query(`update broadcast_recipients set replied_at = '2026-03-14T06:20:00Z' where id = $1`, [rows.rows[1].id]);
    const body = (await status()).body;
    expect(body.replied).toBe(2);
    expect(body.replies).toEqual([
      { customerId: rows.rows[1].code, customerName: rows.rows[1].name, leadId: null, repliedAt: '2026-03-14T06:20:00.000Z' },
      { customerId: rows.rows[0].code, customerName: rows.rows[0].name, leadId: 'LD-2026-901', repliedAt: '2026-03-14T06:30:00.000Z' },
    ]);
  });

  it('a karigar is refused, an unknown broadcast is not_found, and a read writes nothing', async () => {
    expect((await status(code, h.karigar)).status).toBe(403);
    expect((await status('BC-2026-9999')).status).toBe(404);
    const before = await broadcastOf(h, code);
    await status();
    expect(await broadcastOf(h, code)).toEqual(before);
  });

  it('a broadcast of 5,000 recipients reads in under 2 seconds', async () => {
    const big = await startBroadcastClockHarness();
    try {
      await addGroup(big, 'Regular', { optedIn: 5000, notOptedIn: 0 });
      const { rows } = await big.pool.query<{ id: string }>(
        `insert into broadcasts (shop_id, code, audience, message, status, recipient_count, skipped_count) values ($1, 'BC-2026-5000', 'Regular', 'x', 'sent', 5000, 0) returning id`,
        [big.shop.shopId],
      );
      await big.pool.query(
        `insert into broadcast_recipients (shop_id, broadcast_id, customer_id, send_status, delivered_at, opened_at)
         select $1, $2, id, 'read', now(), now() from customers where shop_id = $1`,
        [big.shop.shopId, rows[0].id],
      );
      const started = Date.now();
      const res = await big.call('readBroadcastStatus', { broadcastId: 'BC-2026-5000' }, { session: big.session });
      expect(Date.now() - started).toBeLessThan(2000);
      expect(res.body).toMatchObject({ sent: 5000, delivered: 5000, opened: 5000, failed: 0, replied: 0 });
    } finally {
      await big.close();
    }
  }, 60_000);
});
