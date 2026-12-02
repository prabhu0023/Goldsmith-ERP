/**
 * Read Wish preview (EP-33-S11) over HTTP as Rajesh Verma at 08:30 on 14 March 2026: the text the
 * customer would read, filled by the same functions the send uses, from the version the sends
 * use, with the chosen or default slot's name; nothing is written and nothing is sent.
 */
import { fillWishName } from '@goldsmith/shared';
import { expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import { addTemplate, outboundOf } from '../whatsapp/whatsapp-test-helpers.js';
import {
  ANNIVERSARY_TEXT,
  ARJUN_KAVYA,
  addWishCustomer,
  approveWishTemplates,
  BIRTHDAY_TEXT,
  PRIYA,
  RAJESH_SLOT,
  RAVI,
  SANJAY_SLOT,
  setSlots,
  startWishesHarness,
  type WishesHarness,
  wishRows,
} from './wish-test-helpers.js';
interface Setup {
  h: WishesHarness;
  fake: FakeWhatsAppProvider;
}
async function withShop(fn: (s: Setup) => Promise<void>, opts: { approved?: boolean } = {}): Promise<void> {
  const h = await startWishesHarness();
  const fake = new FakeWhatsAppProvider();
  try {
    await setSlots(h, { 1: SANJAY_SLOT, 2: RAJESH_SLOT });
    await approveWishTemplates(h, fake, opts.approved === false ? 'pending' : 'approved');
    await fn({ h, fake });
  } finally {
    await h.close();
  }
}
const preview = (h: WishesHarness, input: Record<string, unknown>, session = h.session) => h.call('readWishPreview', input, { session });
const V2 = 'Happy birthday {name}! From all of us at Jai Gulab Dev.';
describeDb('Wish preview (EP-33-S11)', () => {
  it('EP-33-S11 AC1: Arjun & Kavya\'s anniversary tomorrow previews the approved text with "Arjun" from "Sanjay (Owner)"', () =>
    withShop(async (s) => {
      const arjun = await addWishCustomer(s.h, ARJUN_KAVYA);
      const res = await preview(s.h, { customerId: arjun.code, occasion: 'anniversary' });
      expect(res).toEqual({
        status: 200,
        body: {
          ok: true,
          text: fillWishName(ANNIVERSARY_TEXT, 'Arjun & Kavya'),
          firstName: 'Arjun',
          senderName: 'Sanjay (Owner)',
          templateVersion: 1,
          waitingForApproval: false,
        },
      });
      expect(res.body.text).toMatch(/^Happy anniversary Arjun! /);
    }));
  it('EP-33-S11 AC2: with version 2 pending and version 1 approved, Priya\'s preview shows version 1', () =>
    withShop(async (s) => {
      await s.h.pool.query(
        `insert into wish_templates (shop_id, occasion, text, version, provider_template_name) values ($1, 'birthday', $2, 2, 'wish_birthday_v2')`,
        [s.h.shop.shopId, V2],
      );
      await addTemplate(s.h.pool, s.h.shop, { name: 'wish_birthday_v2', purpose: 'wish', body: 'Happy birthday {{1}}! From all of us at Jai Gulab Dev.', status: 'pending' });
      const priya = await addWishCustomer(s.h, PRIYA);
      const res = await preview(s.h, { customerId: priya.code, occasion: 'birthday' });
      expect(res.body).toMatchObject({ text: fillWishName(BIRTHDAY_TEXT, 'Priya Malhotra'), templateVersion: 1, waitingForApproval: false });
    }));
  it('EP-33-S11 AC2: with no version approved, the preview shows the newest text waiting for approval', () =>
    withShop(
      async (s) => {
        const priya = await addWishCustomer(s.h, PRIYA);
        const res = await preview(s.h, { customerId: priya.code, occasion: 'birthday' });
        expect(res.body).toMatchObject({ text: fillWishName(BIRTHDAY_TEXT, 'Priya Malhotra'), templateVersion: 1, waitingForApproval: true });
      },
      { approved: false },
    ));
  it('EP-33-S11 AC3: switching "SENT FROM" to slot 2 previews the slot 2 name; a switched-off slot is refused (422)', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const res = await preview(s.h, { customerId: priya.code, occasion: 'birthday', senderSlot: 2 });
      expect(res.status).toBe(200);
      expect(res.body.senderName).toBe('Rajesh Verma');
      await setSlots(s.h, { 1: SANJAY_SLOT, 2: { ...RAJESH_SLOT, active: false } });
      const off = await preview(s.h, { customerId: priya.code, occasion: 'birthday', senderSlot: 2 });
      expect(off).toEqual({ status: 422, body: { code: 'rule_refused', message: 'Sender 2 is not switched on for wishes.' } });
    }));
  it('EP-33-S11 AC4: a preview writes nothing and sends nothing, also for a customer who is not opted in', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const ravi = await addWishCustomer(s.h, RAVI);
      const count = async () =>
        (
          await s.h.pool.query<{ audit: number; jobs: number }>(
            `select (select count(*)::int from audit_entries where shop_id = $1) as audit,
                    (select count(*)::int from pending_jobs where shop_id = $1) as jobs`,
            [s.h.shop.shopId],
          )
        ).rows[0];
      const before = await count();
      expect((await preview(s.h, { customerId: priya.code, occasion: 'birthday' })).status).toBe(200);
      const notOptedIn = await preview(s.h, { customerId: ravi.code, occasion: 'birthday' });
      expect(notOptedIn.status).toBe(200);
      expect(notOptedIn.body.text).toMatch(/^Happy birthday Ravi! /);
      expect(await wishRows(s.h)).toEqual([]);
      expect(await outboundOf(s.h.pool, s.h.shop)).toEqual([]);
      expect(await count()).toEqual(before);
      expect(s.fake.calls).toEqual([]);
    }));
  it('EP-33-S11: an unknown customer is not_found (404), an occasion not today or tomorrow is a validation error (400), a karigar is refused (403)', () =>
    withShop(async (s) => {
      const missing = await preview(s.h, { customerId: 'CU-404', occasion: 'birthday' });
      expect(missing).toEqual({ status: 404, body: { code: 'not_found', message: 'Customer CU-404 was not found.' } });
      const priya = await addWishCustomer(s.h, PRIYA);
      const notDue = await preview(s.h, { customerId: priya.code, occasion: 'anniversary' });
      expect(notDue).toEqual({
        status: 400,
        body: { code: 'validation', field: 'occasion', message: 'Priya Malhotra has no anniversary today or tomorrow.' },
      });
      const karigar = await preview(s.h, { customerId: priya.code, occasion: 'birthday' }, s.h.karigar);
      expect(karigar.status).toBe(403);
      expect(karigar.body.code).toBe('forbidden');
    }));
});
