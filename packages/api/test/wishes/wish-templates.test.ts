/**
 * The owner's wish message (EP-33-S8) and its audit entry (S13 AC3) over HTTP, with a
 * FakeWhatsAppProvider as the app's provider: a save stores a new version and registers it with
 * WhatsApp as wish_<occasion>_v<n>; sends use the newest approved version; a text without {name}
 * once, a staff caller and WhatsApp not connected store nothing.
 */
import { expect, it } from 'vitest';
import { NOT_CONNECTED_TEMPLATE, applyTemplateStatus } from '../../src/whatsapp/templates.js';
import { describeDb } from '../db/db-test-helpers.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import {
  addWishCustomer,
  approveWishTemplates,
  BIRTHDAY_TEXT,
  outboundDeps,
  PRIYA,
  runWishJobs,
  SANJAY_SLOT,
  setSlots,
  startWishesHarness,
  type WishesHarness,
  wishRows,
} from './wish-test-helpers.js';
const V2 = 'Happy birthday {name}! From all of us at Jai Gulab Dev.';
interface Setup {
  h: WishesHarness;
  fake: FakeWhatsAppProvider;
}
async function withShop(fn: (s: Setup) => Promise<void>, opts: { connected?: boolean } = {}): Promise<void> {
  const fake = new FakeWhatsAppProvider();
  const h = await startWishesHarness(opts.connected === false ? {} : { whatsapp: { provider: fake } });
  try {
    await setSlots(h, { 1: SANJAY_SLOT });
    await approveWishTemplates(h, fake);
    await fn({ h, fake });
  } finally {
    await h.close();
  }
}
const saveText = (h: WishesHarness, text: string, session = h.owner) =>
  h.call('updateWishTemplate', { occasion: 'birthday', text }, { session });
const versions = async (h: WishesHarness) =>
  (
    await h.pool.query<{ version: number; text: string; provider_template_name: string; edited_by: string | null; edited_at: Date }>(
      `select version, text, provider_template_name, edited_by, edited_at from wish_templates
        where shop_id = $1 and occasion = 'birthday' order by version`,
      [h.shop.shopId],
    )
  ).rows;
const birthdaySetup = async (h: WishesHarness) => {
  const res = await h.call('readWishSetup', {}, { session: h.session });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body.templates as Array<Record<string, unknown>>).find((t) => t.occasion === 'birthday');
};
const sendPriya = async (s: Setup) => {
  const priya = await addWishCustomer(s.h, PRIYA);
  const res = await s.h.call('sendWishes', { items: [{ customerId: priya.code, occasion: 'birthday' }] }, { session: s.h.session });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  await runWishJobs(s.h, outboundDeps(s.h, s.fake));
};
describeDb('Wish message (EP-33-S8)', () => {
  it('EP-33-S8 AC1: Sanjay saves the birthday message; version 2 is stored by him at the server time, version 1 kept, and registered with {{1}}', () =>
    withShop(async (s) => {
      const res = await saveText(s.h, V2);
      expect(res).toEqual({ status: 200, body: { ok: true, version: 2 } });
      expect(await versions(s.h)).toEqual([
        expect.objectContaining({ version: 1, text: BIRTHDAY_TEXT, provider_template_name: 'wish_birthday', edited_by: null }),
        { version: 2, text: V2, provider_template_name: 'wish_birthday_v2', edited_by: s.h.ownerId, edited_at: s.h.clock.now() },
      ]);
      expect(s.fake.registered).toEqual([
        expect.objectContaining({ name: 'wish_birthday_v2', language: 'en', body: 'Happy birthday {{1}}! From all of us at Jai Gulab Dev.', examples: ['Priya'] }),
      ]);
      expect(await birthdaySetup(s.h)).toEqual({
        occasion: 'birthday',
        text: V2,
        version: 2,
        approval: 'pending',
        rejectionReason: null,
        sendingVersion: 1,
        sendingText: BIRTHDAY_TEXT,
        editedBy: 'Sanjay Seth',
        editedAt: s.h.clock.now().toISOString(),
      });
    }));
  it('EP-33-S8 AC2: once version 2 is approved, Priya\'s wish reads "Happy birthday Priya! From all of us at Jai Gulab Dev." and records version 2', () =>
    withShop(async (s) => {
      expect((await saveText(s.h, V2)).status).toBe(200);
      expect(await applyTemplateStatus(s.h.pool, s.h.shop, { name: 'wish_birthday_v2', status: 'approved', at: s.h.clock.now() })).toBe(true);
      await sendPriya(s);
      expect(s.fake.delivered).toEqual([
        expect.objectContaining({ templateName: 'wish_birthday_v2', text: 'Happy birthday Priya! From all of us at Jai Gulab Dev.' }),
      ]);
      expect(await wishRows(s.h)).toEqual([expect.objectContaining({ template_version: 2, delivery_status: 'sent' })]);
      expect(await birthdaySetup(s.h)).toMatchObject({ approval: 'approved', sendingVersion: 2, sendingText: V2 });
    }));
  it('EP-33-S8 AC3: while version 2 is pending, sends use version 1 and the setup shows it waiting for approval', () =>
    withShop(async (s) => {
      expect((await saveText(s.h, V2)).status).toBe(200);
      await sendPriya(s);
      expect(s.fake.delivered).toEqual([expect.objectContaining({ templateName: 'wish_birthday', text: expect.stringContaining('Warm wishes') })]);
      expect(await wishRows(s.h)).toEqual([expect.objectContaining({ template_version: 1 })]);
      expect(await birthdaySetup(s.h)).toMatchObject({ version: 2, approval: 'pending', sendingVersion: 1 });
      // A rejection shows with Meta's reason, and sends still use version 1.
      await applyTemplateStatus(s.h.pool, s.h.shop, { name: 'wish_birthday_v2', status: 'rejected', reason: 'INVALID_FORMAT', at: s.h.clock.now() });
      expect(await birthdaySetup(s.h)).toMatchObject({ approval: 'rejected', rejectionReason: 'INVALID_FORMAT', sendingVersion: 1 });
    }));
  it('EP-33-S8 AC4: a text with no {name} or with "{nmae}" is refused (422) and nothing is stored', () =>
    withShop(async (s) => {
      for (const text of ['Happy birthday! From all of us at Jai Gulab Dev.', 'Happy birthday {nmae}! From all of us at Jai Gulab Dev.']) {
        const res = await saveText(s.h, text);
        expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: 'The message must contain {name} once.' } });
      }
      const twice = await saveText(s.h, 'Happy birthday {name} {name}!');
      expect(twice.status).toBe(422);
      expect((await versions(s.h)).map((v) => v.version)).toEqual([1]);
      expect(s.fake.registered).toEqual([]);
      const empty = await saveText(s.h, '   ');
      expect(empty.status).toBe(400);
      expect(empty.body.code).toBe('validation');
    }));
  it('EP-33-S8 AC5: Rajesh (staff) is refused (403) and the message stays at its version', () =>
    withShop(async (s) => {
      const res = await saveText(s.h, V2, s.h.session);
      expect(res).toEqual({ status: 403, body: { code: 'forbidden', message: 'Only the owner can change the shop rules.' } });
      expect((await versions(s.h)).map((v) => v.version)).toEqual([1]);
      expect(s.fake.registered).toEqual([]);
    }));
  it('EP-33-S8: with WhatsApp not connected the save is refused with EP-12\'s sentence and nothing is stored', () =>
    withShop(
      async (s) => {
        const res = await saveText(s.h, V2);
        expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: NOT_CONNECTED_TEMPLATE } });
        expect((await versions(s.h)).map((v) => v.version)).toEqual([1]);
        const audit = await s.h.pool.query("select 1 from audit_entries where shop_id = $1 and kind = 'wish_template_changed'", [s.h.shop.shopId]);
        expect(audit.rows).toEqual([]);
      },
      { connected: false },
    ));
  it('EP-33-S13 AC3: saving version 2 writes one wish_template_changed entry with the text before and after and version 2', () =>
    withShop(async (s) => {
      expect((await saveText(s.h, V2)).status).toBe(200);
      const { rows } = await s.h.pool.query(
        `select actor_name, actor_role, kind, entity_type, entity_id, summary, before_value, after_value
           from audit_entries where shop_id = $1 and kind in ('wish_template_changed', 'whatsapp_template_registered') order by kind`,
        [s.h.shop.shopId],
      );
      expect(rows).toEqual([
        expect.objectContaining({ kind: 'whatsapp_template_registered', entity_id: 'wish_birthday_v2' }),
        {
          actor_name: 'Sanjay Seth',
          actor_role: 'owner',
          kind: 'wish_template_changed',
          entity_type: 'wish_template',
          entity_id: 'birthday',
          summary: 'Birthday wish message saved as version 2',
          before_value: { text: BIRTHDAY_TEXT, version: 1 },
          after_value: { text: V2, version: 2 },
        },
      ]);
    }));
});
