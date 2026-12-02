/**
 * List Wishes queue (EP-33-S2, S3 and S6 server parts) over HTTP: Rajesh Verma reads today's and
 * tomorrow's birthdays and anniversaries at 08:30 on 14 March 2026 in the shop. Each test has a
 * shop of its own.
 */
import { expect, it } from 'vitest';
import { recordConsentEvent } from '../../src/customers/record-consent.js';
import { withTransaction } from '../../src/db/transaction.js';
import { OCCASIONS_SQL, occasionsParams } from '../../src/wishes/wish-store.js';
import { describeDb } from '../db/db-test-helpers.js';
import {
  ARJUN_KAVYA,
  addWishCustomer,
  PRIYA,
  RAVI,
  startWishesHarness,
  type WishesHarness,
} from './wish-test-helpers.js';
type Item = Record<string, unknown>;
async function withHarness(fn: (h: WishesHarness) => Promise<void>): Promise<void> {
  const h = await startWishesHarness();
  try {
    await fn(h);
  } finally {
    await h.close();
  }
}
const autoSend = (h: WishesHarness, on: boolean) =>
  h.pool.query('update settings set auto_send_wishes = $2 where shop_id = $1', [h.shop.shopId, on]);
async function queue(h: WishesHarness, session = h.session): Promise<{ status: number; body: Record<string, unknown> }> {
  return h.call('listWishesQueue', {}, { session });
}
const items = (body: Record<string, unknown>) => body.items as Item[];
const rowOf = (body: Record<string, unknown>, name: string, occasion?: string) =>
  items(body).find((i) => i.name === name && (occasion === undefined || i.occasion === occasion));
describeDb('List Wishes queue (EP-33-S2, S3, S6)', () => {
  it('EP-33-S2 AC1: at 08:30 on 14 March, Priya and Ravi (birthdays today) and Arjun & Kavya (anniversary tomorrow): 3 rows', () =>
    withHarness(async (h) => {
      await addWishCustomer(h, PRIYA);
      await addWishCustomer(h, ARJUN_KAVYA);
      await addWishCustomer(h, RAVI);
      await addWishCustomer(h, { name: 'Neha Kapoor', phone: '+91 98410 44444', dob: '1990-03-16', optedIn: true });
      const res = await queue(h);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ ok: true, today: '2026-03-14', tomorrow: '2026-03-15', count: 3 });
      expect(items(res.body).map((i) => [i.name, i.occasion, i.when])).toEqual([
        ['Priya Malhotra', 'birthday', 'today'],
        ['Ravi Shankar', 'birthday', 'today'],
        ['Arjun & Kavya', 'anniversary', 'tomorrow'],
      ]);
      // No birth or anniversary date leaves the server.
      expect(JSON.stringify(res.body)).not.toMatch(/1992|1988|2015-03-15/);
    }));
  it('EP-33-S2 AC2: at 23:45 on 13 March in the shop (18:15 UTC), today is 13 March and tomorrow 14 March', () =>
    withHarness(async (h) => {
      h.clock.set(new Date('2026-03-13T18:15:00Z'));
      await addWishCustomer(h, PRIYA);
      await addWishCustomer(h, { name: 'Meera Iyer', phone: '+91 98410 55555', dob: '1990-03-13', optedIn: true });
      const res = await queue(h);
      expect(res.body).toMatchObject({ today: '2026-03-13', tomorrow: '2026-03-14', count: 2 });
      expect(items(res.body).map((i) => [i.name, i.when])).toEqual([
        ['Meera Iyer', 'today'],
        ['Priya Malhotra', 'tomorrow'],
      ]);
    }));
  it('EP-33-S2 AC3: a customer with a birthday and an anniversary today has two rows', () =>
    withHarness(async (h) => {
      await addWishCustomer(h, { ...PRIYA, anniversary: '2018-03-14' });
      const res = await queue(h);
      expect(items(res.body).map((i) => [i.name, i.occasion, i.when])).toEqual([
        ['Priya Malhotra', 'birthday', 'today'],
        ['Priya Malhotra', 'anniversary', 'today'],
      ]);
      expect(res.body.count).toBe(2);
    }));
  it('EP-33-S2 AC4: an erased customer and a customer with no dates are not listed', () =>
    withHarness(async (h) => {
      await addWishCustomer(h, { name: 'Erased Person', phone: '+91 98410 66666', dob: '1980-03-14', optedIn: false, status: 'erased' });
      await addWishCustomer(h, { name: 'No Dates', phone: '+91 98410 77777', optedIn: true });
      const res = await queue(h);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ count: 0, items: [] });
    }));
  it('EP-33-S2 AC5: with 5,000 customers the queue answers in under 2 seconds and the plan uses the month-and-day indexes', () =>
    withHarness(async (h) => {
      await h.pool.query(
        `insert into customers (shop_id, code, name, phone, customer_group, dob, anniversary, opted_in)
         select $1, 'CU-L' || g, 'Load customer ' || g, '+91 90000 ' || lpad(g::text, 5, '0'), 'Regular',
                date '1970-01-01' + (g * 7) % 18000, case when g % 3 = 0 then date '1995-01-01' + (g * 11) % 9000 end, g % 2 = 0
           from generate_series(1, 5000) g`,
        [h.shop.shopId],
      );
      await h.pool.query('analyze customers');
      const started = Date.now();
      const res = await queue(h);
      const took = Date.now() - started;
      expect(res.status).toBe(200);
      expect(res.body.count as number).toBeGreaterThan(0);
      expect(took).toBeLessThan(2000);
      const plan = await h.pool.query<{ 'QUERY PLAN': string }>(
        `explain ${OCCASIONS_SQL}`,
        occasionsParams(h.shop, { today: '2026-03-14', tomorrow: '2026-03-15' }),
      );
      const text = plan.rows.map((r) => r['QUERY PLAN']).join('\n');
      expect(text).toContain('customers_dob_month_day');
      expect(text).toContain('customers_anniversary_month_day');
    }));
  it('EP-33-S3 AC1, AC2, AC4: the group line and consent line of each row, with auto-send on', () =>
    withHarness(async (h) => {
      await autoSend(h, true);
      await addWishCustomer(h, PRIYA);
      await addWishCustomer(h, ARJUN_KAVYA);
      await addWishCustomer(h, RAVI);
      const res = await queue(h);
      expect(res.body.autoSend).toBe(true);
      expect(rowOf(res.body, 'Priya Malhotra')).toMatchObject({
        occasion: 'birthday',
        when: 'today',
        group: 'VIP Bridal',
        groupLine: 'VIP Bridal · last took home Polki kada',
        pieceCount: 1,
        lastPieceName: 'Polki kada',
        optedIn: true,
        consentLine: 'opted in · will auto-send at 9 am unless you send now',
        action: 'send_now',
        wish: null,
      });
      expect(rowOf(res.body, 'Arjun & Kavya')).toMatchObject({
        groupLine: 'High net worth · 4 pieces with us',
        pieceCount: 4,
        consentLine: 'opted in · scheduled for 9 am tomorrow',
        action: 'preview',
      });
      // "Festive collector" is not one of the four customer groups; Ravi's stored group is shown.
      expect(rowOf(res.body, 'Ravi Shankar')).toMatchObject({
        groupLine: 'Regular',
        optedIn: false,
        consentLine: 'not opted in to WhatsApp · will not auto-send',
      });
    }));
  it('EP-33-S3 AC3: with auto-send off both opted-in rows read "opted in · auto-send is off"', () =>
    withHarness(async (h) => {
      await autoSend(h, false);
      await addWishCustomer(h, PRIYA);
      await addWishCustomer(h, ARJUN_KAVYA);
      const res = await queue(h);
      expect(res.body.autoSend).toBe(false);
      expect(rowOf(res.body, 'Priya Malhotra')?.consentLine).toBe('opted in · auto-send is off');
      expect(rowOf(res.body, 'Arjun & Kavya')?.consentLine).toBe('opted in · auto-send is off');
    }));
  it('EP-33-S6 AC1, AC4: not-opted-in rows, today and tomorrow, offer "Call instead" with the stored phone; opted-in rows carry no phone', () =>
    withHarness(async (h) => {
      await addWishCustomer(h, PRIYA);
      await addWishCustomer(h, RAVI);
      await addWishCustomer(h, { name: 'Suresh Nair', phone: '+91 98410 88888', anniversary: '2001-03-15', optedIn: false });
      const res = await queue(h);
      expect(rowOf(res.body, 'Ravi Shankar')).toMatchObject({ when: 'today', action: 'call_instead', phone: '+91 98410 33300' });
      expect(rowOf(res.body, 'Suresh Nair')).toMatchObject({
        when: 'tomorrow',
        action: 'call_instead',
        phone: '+91 98410 88888',
        consentLine: 'not opted in to WhatsApp · will not auto-send',
      });
      expect(rowOf(res.body, 'Priya Malhotra')).toMatchObject({ action: 'send_now', phone: null });
      // Reading the queue sends nothing and stores nothing.
      const { rows } = await h.pool.query('select 1 from wishes where shop_id = $1', [h.shop.shopId]);
      expect(rows).toEqual([]);
    }));
  it('EP-17-S7 AC5: Priya, opted out by STOP, is still listed as not opted in so staff can call her', () =>
    withHarness(async (h) => {
      const priya = await addWishCustomer(h, PRIYA);
      await withTransaction(h.pool, (client) =>
        recordConsentEvent(client, h.shop, {
          customerId: priya.id,
          customerCode: priya.code,
          kind: 'opt_out',
          source: 'whatsapp_reply',
          actor: { kind: 'system', name: 'WhatsApp intake' },
          at: new Date('2026-03-13T10:00:00Z'),
          reason: 'STOP',
        }),
      );
      const res = await queue(h);
      expect(rowOf(res.body, 'Priya Malhotra')).toMatchObject({
        optedIn: false,
        consentLine: 'not opted in to WhatsApp · will not auto-send',
        action: 'call_instead',
      });
    }));
  it('EP-33-S2: a karigar is refused (403 forbidden); the owner may read the queue', () =>
    withHarness(async (h) => {
      await addWishCustomer(h, PRIYA);
      const refused = await queue(h, h.karigar);
      expect(refused.status).toBe(403);
      expect(refused.body.code).toBe('forbidden');
      const owner = await queue(h, h.owner);
      expect(owner.status).toBe(200);
      expect(owner.body.count).toBe(1);
    }));
});
