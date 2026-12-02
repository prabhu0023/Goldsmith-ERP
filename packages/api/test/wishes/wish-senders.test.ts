/**
 * The owner's two wish senders (EP-33-S7) over HTTP: Read Wish setup lists the EP-12 sender
 * numbers with their wish slots (never a phone), Update Sender identities is the owner's alone,
 * refuses a third slot, an unknown number and a stale version, and writes wish_sender_changed.
 * The 9 am run (wishes-9am and wish-send jobs) sends from the default slot with a
 * FakeWhatsAppProvider.
 */
import { expect, it } from 'vitest';
import { wishesJob } from '../../src/jobs/handlers/wishes-9am.js';
import { describeDb } from '../db/db-test-helpers.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import { addSenders } from '../whatsapp/whatsapp-test-helpers.js';
import {
  addWishCustomer,
  approveWishTemplates,
  NINE,
  outboundDeps,
  PRIYA,
  runWishJobs,
  SANJAY_REF,
  startWishesHarness,
  type WishesHarness,
  wishRows,
} from './wish-test-helpers.js';
interface Identity {
  name: string;
  wishSlot: number | null;
  wishDisplayName: string | null;
  active: boolean;
  isDefault: boolean;
}
async function withShop(fn: (h: WishesHarness) => Promise<void>): Promise<void> {
  const h = await startWishesHarness();
  try {
    await addSenders(h.pool, h.shop);
    await fn(h);
  } finally {
    await h.close();
  }
}
const setup = async (h: WishesHarness, session = h.owner) => {
  const res = await h.call('readWishSetup', {}, { session });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.senders as { version: number; identities: Identity[] };
};
type Slot = { slot: number; identity: string; displayName: string; active: boolean };
const save = async (h: WishesHarness, slots: Slot[], defaultSlot: number, opts: { version?: number; session?: string } = {}) =>
  h.call(
    'updateWishSenders',
    { version: opts.version ?? (await setup(h)).version, slots, defaultSlot },
    { session: opts.session ?? h.owner },
  );
const SANJAY_MAIN: Slot = { slot: 1, identity: 'JGD Main', displayName: 'Sanjay (Owner)', active: true };
const DESK: Slot = { slot: 2, identity: 'JGD Desk', displayName: 'Rajesh Verma', active: true };
const senderAudit = async (h: WishesHarness) =>
  (
    await h.pool.query(
      `select actor_name, actor_role, kind, entity_type, entity_id, summary, before_value, after_value
         from audit_entries where shop_id = $1 and kind = 'wish_sender_changed' order by at, id`,
      [h.shop.shopId],
    )
  ).rows;
describeDb('Wish senders (EP-33-S7)', () => {
  it('EP-33-S7 AC1: Sanjay sets slot 1 "Sanjay (Owner)" on JGD Main and slot 2 on JGD Desk; both are stored and listed', () =>
    withShop(async (h) => {
      const res = await save(h, [SANJAY_MAIN, DESK], 1);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.ok).toBe(true);
      const senders = await setup(h, h.session);
      expect(senders.identities).toEqual([
        { name: 'JGD Main', wishSlot: 1, wishDisplayName: 'Sanjay (Owner)', active: true, isDefault: true },
        { name: 'JGD Desk', wishSlot: 2, wishDisplayName: 'Rajesh Verma', active: true, isDefault: false },
      ]);
      expect(senders.version).toBe(res.body.version);
      // The phone of a sender number is never returned.
      expect(JSON.stringify(senders)).not.toContain('+9198');
      const karigar = await h.call('readWishSetup', {}, { session: h.karigar });
      expect(karigar.status).toBe(403);
      expect(karigar.body.code).toBe('forbidden');
    }));
  it('EP-33-S7 AC2: slot 1 is the default, so the 9 am run sends every wish from slot 1', () =>
    withShop(async (h) => {
      const fake = new FakeWhatsAppProvider();
      await approveWishTemplates(h, fake);
      await h.pool.query('update settings set auto_send_wishes = true where shop_id = $1', [h.shop.shopId]);
      const saved = await save(h, [{ ...SANJAY_MAIN, identity: 'JGD Desk' }, { ...DESK, identity: 'JGD Main' }], 1);
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      await addWishCustomer(h, PRIYA);
      h.clock.set(new Date(NINE));
      await runWishJobs(h, outboundDeps(h, fake), [wishesJob]);
      expect(fake.delivered).toEqual([expect.objectContaining({ from: SANJAY_REF, to: '+919841011111' })]);
      expect(await wishRows(h)).toEqual([expect.objectContaining({ sender_slot: 1, delivery_status: 'sent' })]);
      const sent = await h.call('listSentWishes', {}, { session: h.session });
      expect((sent.body.items as Array<Record<string, unknown>>)[0]).toMatchObject({ senderName: 'Sanjay (Owner)', sentBy: 'System' });
    }));
  it('EP-33-S7 AC3: Rajesh (staff) is refused with the owner sentence and nothing changes', () =>
    withShop(async (h) => {
      const before = await setup(h);
      const res = await save(h, [SANJAY_MAIN], 1, { session: h.session });
      expect(res).toEqual({ status: 403, body: { code: 'forbidden', message: 'Only the owner can change the shop rules.' } });
      expect(await setup(h)).toEqual(before);
      expect(await senderAudit(h)).toEqual([]);
    }));
  it('EP-33-S7 AC4: a third slot or an unknown sender is a validation error (400) and the stored slots stay', () =>
    withShop(async (h) => {
      expect((await save(h, [SANJAY_MAIN, DESK], 1)).status).toBe(200);
      const stored = await setup(h);
      const third = await save(h, [{ ...DESK, slot: 3 }], 1);
      expect(third.status).toBe(400);
      expect(third.body.code).toBe('validation');
      const three = await save(h, [SANJAY_MAIN, DESK, { ...DESK, slot: 1 }], 1);
      expect(three.status).toBe(400);
      expect(three.body.code).toBe('validation');
      const unknown = await save(h, [SANJAY_MAIN, { ...DESK, identity: 'JGD Back Office' }], 1);
      expect(unknown).toEqual({
        status: 400,
        body: { code: 'validation', field: 'slots', message: 'The WhatsApp sender JGD Back Office is not set up.' },
      });
      const twice = await save(h, [SANJAY_MAIN, { ...DESK, slot: 1 }], 1);
      expect(twice.status).toBe(400);
      expect(twice.body.field).toBe('slots');
      const sameNumber = await save(h, [SANJAY_MAIN, { ...DESK, identity: 'JGD Main' }], 1);
      expect(sameNumber.status).toBe(400);
      expect(sameNumber.body.field).toBe('slots');
      const offDefault = await save(h, [{ ...SANJAY_MAIN, active: false }, DESK], 1);
      expect(offDefault).toEqual({
        status: 400,
        body: { code: 'validation', field: 'defaultSlot', message: 'Choose a default sender that is switched on.' },
      });
      expect(await setup(h)).toEqual(stored);
    }));
  it('EP-33-S7 AC5: slot 2 switched off shows inactive, and a send from slot 2 is refused (422)', () =>
    withShop(async (h) => {
      const fake = new FakeWhatsAppProvider();
      await approveWishTemplates(h, fake);
      expect((await save(h, [SANJAY_MAIN, { ...DESK, active: false }], 1)).status).toBe(200);
      const senders = await setup(h, h.session);
      expect(senders.identities.filter((i) => i.wishSlot !== null).map((i) => [i.wishSlot, i.active])).toEqual([
        [1, true],
        [2, false],
      ]);
      const priya = await addWishCustomer(h, PRIYA);
      const res = await h.call('sendWishes', { items: [{ customerId: priya.code, occasion: 'birthday' }], senderSlot: 2 }, { session: h.session });
      expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: 'Sender 2 is not switched on for wishes.' } });
      expect(await wishRows(h)).toEqual([]);
    }));
  it('EP-33-S7: a save against an older senders version is refused (409 conflict) and changes nothing', () =>
    withShop(async (h) => {
      const read = await setup(h);
      expect((await save(h, [SANJAY_MAIN], 1, { version: read.version })).status).toBe(200);
      const after = await setup(h);
      const stale = await save(h, [DESK], 2, { version: read.version });
      expect(stale).toEqual({
        status: 409,
        body: { code: 'conflict', message: 'The senders were changed a moment ago. Check and save again.' },
      });
      expect(await setup(h)).toEqual(after);
    }));
  it('EP-33-S7: wish_sender_changed holds the slots before and after, with no phone; the same save again writes nothing', () =>
    withShop(async (h) => {
      expect((await save(h, [SANJAY_MAIN], 1)).status).toBe(200);
      h.clock.advance(1000);
      expect((await save(h, [SANJAY_MAIN, DESK], 2)).status).toBe(200);
      const entries = await senderAudit(h);
      expect(entries).toHaveLength(2);
      expect(entries[1]).toMatchObject({
        actor_name: 'Sanjay Seth',
        actor_role: 'owner',
        entity_type: 'wish_sender',
        entity_id: 'senders',
        summary: 'Wish senders: slot 1 Sanjay (Owner) on JGD Main, slot 2 Rajesh Verma on JGD Desk (default)',
        before_value: {
          slots: [{ slot: 1, identity: 'JGD Main', displayName: 'Sanjay (Owner)', active: true, isDefault: true }],
        },
        after_value: {
          slots: [
            { slot: 1, identity: 'JGD Main', displayName: 'Sanjay (Owner)', active: true, isDefault: false },
            { slot: 2, identity: 'JGD Desk', displayName: 'Rajesh Verma', active: true, isDefault: true },
          ],
        },
      });
      expect(JSON.stringify(entries)).not.toContain('+9198');
      const version = (await setup(h)).version;
      const again = await save(h, [SANJAY_MAIN, DESK], 2);
      expect(again).toEqual({ status: 200, body: { ok: true, version } });
      expect(await senderAudit(h)).toHaveLength(2);
    }));
});
