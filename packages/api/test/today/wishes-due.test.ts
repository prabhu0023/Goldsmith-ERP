/**
 * EP-31-S9: List Wishes due today: the birthdays and anniversaries of today in Asia/Kolkata that
 * have not been wished, one line each, with no phone. Rajesh Verma reads at 08:30 on 14 March 2026
 * (the wishes harness clock). Each test has a shop of its own.
 */
import { expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { ARJUN_KAVYA, addWishCustomer, PRIYA, RAVI, startWishesHarness, type WishesHarness } from '../wishes/wish-test-helpers.js';
async function withHarness(fn: (h: WishesHarness) => Promise<void>): Promise<void> {
  const h = await startWishesHarness();
  try {
    await fn(h);
  } finally {
    await h.close();
  }
}
const due = async (h: WishesHarness, session = h.session) => {
  const res = await h.call('listWishesDueToday', {}, { session });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { ok: true; count: number; items: Array<Record<string, unknown>> };
};
const ARJUN_TODAY = { ...ARJUN_KAVYA, anniversary: '2015-03-14' };
describeDb('EP-31-S9 birthdays and anniversaries due today', () => {
  it('AC1: Priya Malhotra, birthday today, reads "VIP Bridal · last bought Polki kada"', () =>
    withHarness(async (h) => {
      const priya = await addWishCustomer(h, PRIYA);
      expect(await due(h)).toEqual({
        ok: true,
        count: 1,
        items: [{ customerId: priya.code, name: 'Priya Malhotra', group: 'VIP Bridal', occasion: 'birthday', line: 'VIP Bridal · last bought Polki kada' }],
      });
    }));
  it('AC2: Arjun & Kavya, anniversary today with 4 purchases, read "High net worth · 4 purchases"', () =>
    withHarness(async (h) => {
      await addWishCustomer(h, ARJUN_TODAY);
      const [row] = (await due(h)).items;
      expect(row).toMatchObject({ name: 'Arjun & Kavya', occasion: 'anniversary', line: 'High net worth · 4 purchases' });
    }));
  it('AC3: two rows are counted as 2; none answers an empty list; tomorrow\'s rows are not due', () =>
    withHarness(async (h) => {
      expect(await due(h)).toEqual({ ok: true, count: 0, items: [] });
      await addWishCustomer(h, PRIYA);
      await addWishCustomer(h, ARJUN_KAVYA);
      expect((await due(h)).count).toBe(1);
      await addWishCustomer(h, { ...ARJUN_TODAY, name: 'Arjun & Kavya (today)', phone: '+91 98410 22299' });
      const list = await due(h);
      expect(list.count).toBe(2);
      expect(list.items.map((i) => i.name)).toEqual(['Arjun & Kavya (today)', 'Priya Malhotra']);
    }));
  it('AC4: a customer wished today for that kind is not returned; a failed send is still due', () =>
    withHarness(async (h) => {
      const priya = await addWishCustomer(h, PRIYA);
      const ravi = await addWishCustomer(h, RAVI);
      const insert = (code: string, customerId: string, status: string) =>
        h.pool.query(
          `insert into wishes (shop_id, code, at, customer_id, kind, occasion_year, queued_at, sent_at, delivery_status)
           values ($1, $2, $3, $4, 'birthday', 2026, $3, $3, $5)`,
          [h.shop.shopId, code, '2026-03-14T03:10:00Z', customerId, status],
        );
      await insert('WS-2026-00001', priya.id, 'delivered');
      await insert('WS-2026-00002', ravi.id, 'failed');
      expect((await due(h)).items.map((i) => i.name)).toEqual(['Ravi Shankar']);
    }));
  it('AC5: an erased customer is not returned, and no row holds a phone, a date or a consent line', () =>
    withHarness(async (h) => {
      await addWishCustomer(h, PRIYA);
      await addWishCustomer(h, RAVI);
      await addWishCustomer(h, { name: 'Erased Person', phone: '+91 98410 77777', dob: '1990-03-14', optedIn: false, status: 'erased' });
      const list = await due(h);
      expect(list.items.map((i) => i.name)).toEqual(['Priya Malhotra', 'Ravi Shankar']);
      for (const row of list.items) expect(Object.keys(row).sort()).toEqual(['customerId', 'group', 'line', 'name', 'occasion']);
      expect(JSON.stringify(list)).not.toMatch(/98410|1992|1988|opted|consent/i);
    }));
  it('rule: the owner reads the same list; a karigar is refused', () =>
    withHarness(async (h) => {
      await addWishCustomer(h, PRIYA);
      expect(await due(h, h.owner)).toEqual(await due(h));
      const refused = await h.call('listWishesDueToday', {}, { session: h.karigar });
      expect(refused.status).toBe(403);
      expect(refused.body).toEqual({ code: 'forbidden', message: 'A karigar can only work on their own jobs.' });
    }));
});
