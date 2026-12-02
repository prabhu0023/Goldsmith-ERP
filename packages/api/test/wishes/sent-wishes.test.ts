/**
 * List Sent wishes and delivery receipts (EP-33-S12) over HTTP as Rajesh Verma on 14 March 2026.
 * Wishes go out through the wish-send job with a FakeWhatsAppProvider; receipts arrive as Meta
 * webhook bodies through the whatsapp-webhook job (as test/whatsapp/receipts.test.ts does), and
 * EP-12's applyReceipt copies them onto the wish.
 */
import { expect, it } from 'vitest';
import { whatsappWebhookJob } from '../../src/whatsapp/inbound.js';
import { describeDb } from '../db/db-test-helpers.js';
import { makeScheduler } from '../jobs/job-test-helpers.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import { fakeIntake, metaBody, outboundOf, queueWebhook, receipt, statusesChange } from '../whatsapp/whatsapp-test-helpers.js';
import {
  ARJUN_KAVYA,
  addWishCustomer,
  approveWishTemplates,
  NINE,
  outboundDeps,
  PRIYA,
  RAJESH_SLOT,
  RAVI,
  runWishJobs,
  SANJAY_SLOT,
  setSlots,
  startWishesHarness,
  type WishesHarness,
  wishRows,
} from './wish-test-helpers.js';
interface Setup {
  h: WishesHarness;
  fake: FakeWhatsAppProvider;
  /** Send now as Rajesh, then one tick of the wish-send job. */
  send(customerId: string, occasion?: 'birthday' | 'anniversary'): Promise<void>;
  /** One Meta status receipt through the whatsapp-webhook job. */
  receive(wamid: string, status: string, extra?: Record<string, unknown>): Promise<void>;
}
async function withShop(fn: (s: Setup) => Promise<void>): Promise<void> {
  const h = await startWishesHarness();
  const fake = new FakeWhatsAppProvider();
  const webhook = whatsappWebhookJob({ pool: h.pool, provider: fake, intake: fakeIntake(), optOutKeywords: ['STOP'], log: () => {} });
  try {
    await setSlots(h, { 1: SANJAY_SLOT, 2: RAJESH_SLOT });
    await approveWishTemplates(h, fake);
    await fn({
      h,
      fake,
      async send(customerId, occasion = 'birthday') {
        const res = await h.call('sendWishes', { items: [{ customerId, occasion }] }, { session: h.session });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        await runWishJobs(h, outboundDeps(h, fake));
      },
      async receive(wamid, status, extra = {}) {
        await queueWebhook(h.pool, h.shop, metaBody(statusesChange(receipt(wamid, status, h.clock.now().toISOString(), extra))), h.clock.now());
        await makeScheduler(h.pool, h.clock, h.shop, [webhook]).tick();
      },
    });
  } finally {
    await h.close();
  }
}
type Item = Record<string, unknown>;
const sentList = async (h: WishesHarness, session = h.session) => {
  const res = await h.call('listSentWishes', {}, { session });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { ok: true; date: string; todayCount: number; items: Item[] };
};
describeDb('Sent wishes and receipts (EP-33-S12)', () => {
  it('EP-33-S12 AC1: Priya\'s wish sent at 09:00 and delivered at 09:01 shows sent 09:00 and delivered', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      s.h.clock.set(new Date(NINE));
      await s.send(priya.code);
      s.h.clock.advance(60_000);
      await s.receive('wamid.fake.1', 'delivered');
      const list = await sentList(s.h);
      expect(list).toEqual({
        ok: true,
        date: '2026-03-14',
        todayCount: 1,
        items: [
          {
            id: 'WS-2026-00001',
            customerId: priya.code,
            customerName: 'Priya Malhotra',
            occasion: 'birthday',
            senderName: 'Sanjay (Owner)',
            sentBy: 'Rajesh Verma',
            status: 'delivered',
            queuedAt: NINE,
            sentAt: NINE,
            sentAtLocal: '2026-03-14T09:00:00.000+05:30',
            failureReason: null,
            templateVersion: 1,
          },
        ],
      });
      const [message] = await outboundOf(s.h.pool, s.h.shop);
      expect(message.status).toBe('delivered');
      // A read receipt keeps the wish delivered.
      await s.receive('wamid.fake.1', 'read');
      expect((await wishRows(s.h))[0].delivery_status).toBe('delivered');
    }));
  it('EP-33-S12 AC2: a failed receipt "recipient not on WhatsApp" fails the wish with that reason, in the list and the queue', () =>
    withShop(async (s) => {
      const arjun = await addWishCustomer(s.h, { ...ARJUN_KAVYA, anniversary: '2015-03-14' });
      await s.send(arjun.code, 'anniversary');
      await s.receive('wamid.fake.1', 'failed', {
        errors: [{ code: 131026, title: 'Message undeliverable', message: 'recipient not on WhatsApp' }],
      });
      expect(await wishRows(s.h)).toEqual([
        expect.objectContaining({ delivery_status: 'failed', failure_reason: 'recipient not on WhatsApp' }),
      ]);
      const list = await sentList(s.h);
      expect(list.items).toEqual([expect.objectContaining({ status: 'failed', failureReason: 'recipient not on WhatsApp' })]);
      expect(list.todayCount).toBe(0);
      const queue = await s.h.call('listWishesQueue', {}, { session: s.h.session });
      expect((queue.body.items as Item[]).find((i) => i.customerId === arjun.code)).toMatchObject({
        wish: { status: 'failed', failureReason: 'recipient not on WhatsApp' },
      });
    }));
  it('EP-33-S12 AC3: a temporary provider failure fails the wish, and the EP-10 backoff retry sends the same row', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      s.fake.failNext({ kind: 'unavailable' });
      await s.send(priya.code);
      const failed = (await sentList(s.h)).items[0];
      expect(failed).toMatchObject({ id: 'WS-2026-00001', status: 'failed' });
      expect(failed.failureReason).toContain('provider unavailable');
      s.h.clock.advance(60_000);
      await runWishJobs(s.h, outboundDeps(s.h, s.fake));
      expect((await sentList(s.h)).items).toEqual([expect.objectContaining({ id: 'WS-2026-00001', status: 'sent', failureReason: null })]);
      expect(await wishRows(s.h)).toHaveLength(1);
      expect((await outboundOf(s.h.pool, s.h.shop)).map((m) => m.status)).toEqual(['failed', 'sent']);
    }));
  it('EP-33-S12 AC4 (server half): 4 wishes sent today count 4; a wish of yesterday and a skipped one are not counted', () =>
    withShop(async (s) => {
      for (const [i, name] of ['Anita Rao', 'Bina Shah', 'Chitra Iyer', 'Divya Menon'].entries()) {
        const c = await addWishCustomer(s.h, { name, phone: `+91 98410 6000${i}`, dob: `199${i}-03-14`, optedIn: true });
        await s.send(c.code);
      }
      // Ravi is not opted in: skipped, so not counted.
      const ravi = await addWishCustomer(s.h, RAVI);
      await s.h.call('sendWishes', { items: [{ customerId: ravi.code, occasion: 'birthday' }] }, { session: s.h.session });
      // Esha's wish went out at 23:30 on 13 March in the shop: yesterday.
      const esha = await addWishCustomer(s.h, { name: 'Esha Gupta', phone: '+91 98410 60009', dob: '1994-03-13', optedIn: true });
      await s.h.pool.query(
        `insert into wishes (shop_id, code, at, customer_id, kind, occasion_year, queued_at, sent_at, delivery_status)
         values ($1, 'WS-2026-00099', $3, $2, 'birthday', 2026, $3, $3, 'delivered')`,
        [s.h.shop.shopId, esha.id, '2026-03-13T18:00:00Z'],
      );
      const list = await sentList(s.h, s.h.owner);
      expect(list.todayCount).toBe(4);
      expect(list.items.map((i) => i.id)).toEqual(['WS-2026-00004', 'WS-2026-00003', 'WS-2026-00002', 'WS-2026-00001']);
    }));
  it('EP-33-S12: a day with no wishes answers todayCount 0 and no items', () =>
    withShop(async (s) => {
      expect(await sentList(s.h)).toEqual({ ok: true, date: '2026-03-14', todayCount: 0, items: [] });
    }));
  it('EP-33-S12 AC5: a late "sent" receipt after "delivered" leaves the wish delivered', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      await s.send(priya.code);
      await s.receive('wamid.fake.1', 'delivered');
      await s.receive('wamid.fake.1', 'sent');
      expect((await wishRows(s.h))[0].delivery_status).toBe('delivered');
      expect((await sentList(s.h)).items[0].status).toBe('delivered');
    }));
  it('EP-33-S12: a karigar is refused the sent list (403 forbidden)', () =>
    withShop(async (s) => {
      const res = await s.h.call('listSentWishes', {}, { session: s.h.karigar });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('forbidden');
    }));
});
