/**
 * The 9 am auto-send (EP-33-S9) and the consent rules it meets on the way (EP-33-S5 AC2, EP-13-S7
 * AC1, EP-12-S10 AC2, EP-17-S6 AC3, EP-17-S7 AC1): the scheduler runs the wishes-9am job and the
 * wish-send job on the test's clock, with a FakeWhatsAppProvider. 09:00 on 14 March 2026 in the
 * shop is 03:30 UTC.
 */
import { fillWishName } from '@goldsmith/shared';
import { expect, it } from 'vitest';
import { recordConsentEvent } from '../../src/customers/record-consent.js';
import { withTransaction } from '../../src/db/transaction.js';
import { wishesJob } from '../../src/jobs/handlers/wishes-9am.js';
import { scheduleJob } from '../../src/jobs/job-store.js';
import { wishSendJob } from '../../src/wishes/wish-send-job.js';
import { describeDb } from '../db/db-test-helpers.js';
import { makeScheduler, runsOf } from '../jobs/job-test-helpers.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import {
  ARJUN_KAVYA,
  addWishCustomer,
  approveWishTemplates,
  BIRTHDAY_TEXT,
  NINE,
  outboundDeps,
  PRIYA,
  RAJESH_SLOT,
  RAVI,
  SANJAY_REF,
  SANJAY_SLOT,
  setSlots,
  startWishesHarness,
  type WishesHarness,
  wishAudit,
  wishRows,
} from './wish-test-helpers.js';
interface Setup {
  h: WishesHarness;
  fake: FakeWhatsAppProvider;
  /** One scheduler tick over wishes-9am and wish-send at the clock's time (it is not moved to 09:00). */
  tick(): Promise<number>;
}
async function withShop(fn: (s: Setup) => Promise<void>, opts: { autoSend?: boolean } = {}): Promise<void> {
  const h = await startWishesHarness();
  const fake = new FakeWhatsAppProvider();
  try {
    await setSlots(h, { 1: SANJAY_SLOT, 2: RAJESH_SLOT });
    await approveWishTemplates(h, fake);
    await h.pool.query('update settings set auto_send_wishes = $2 where shop_id = $1', [h.shop.shopId, opts.autoSend ?? true]);
    const jobs = [wishesJob, wishSendJob({ outbound: outboundDeps(h, fake), log: () => {} })];
    await fn({ h, fake, tick: () => makeScheduler(h.pool, h.clock, h.shop, jobs).tick() });
  } finally {
    await h.close();
  }
}
const atNine = async (s: Setup) => {
  s.h.clock.set(new Date(NINE));
  await s.tick();
};
const stopFrom = (h: WishesHarness, c: { id: string; code: string }, at: string) =>
  withTransaction(h.pool, (client) =>
    recordConsentEvent(client, h.shop, {
      customerId: c.id,
      customerCode: c.code,
      kind: 'opt_out',
      source: 'whatsapp_reply',
      actor: { kind: 'system', name: 'WhatsApp intake' },
      at: new Date(at),
      reason: 'STOP',
    }),
  );
describeDb('Wishes at 9 am (EP-33-S9)', () => {
  it('EP-33-S9 AC1: at 09:00 one wish goes to Priya from the default sender with "Priya" filled in, sent by System', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      await s.tick();
      expect(await wishRows(s.h)).toEqual([]);
      await atNine(s);
      expect(await wishRows(s.h)).toEqual([
        expect.objectContaining({
          customer_code: priya.code,
          kind: 'birthday',
          occasion_year: 2026,
          delivery_status: 'sent',
          sent_by_user_id: null,
          sender_slot: 1,
          template_version: 1,
        }),
      ]);
      expect(s.fake.delivered).toEqual([
        expect.objectContaining({ from: SANJAY_REF, to: '+919841011111', text: fillWishName(BIRTHDAY_TEXT, 'Priya Malhotra') }),
      ]);
      expect(await wishAudit(s.h)).toEqual([
        expect.objectContaining({ actor_id: null, actor_name: 'Scheduler', actor_role: 'system', entity_id: 'WS-2026-00001' }),
      ]);
    }));
  it('EP-33-S9 AC2: Rajesh sent Priya\'s wish at 08:40, so the 9 am run sends her nothing more', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      s.h.clock.set(new Date('2026-03-14T03:10:00Z'));
      const res = await s.h.call('sendWishes', { items: [{ customerId: priya.code, occasion: 'birthday' }] }, { session: s.h.session });
      expect(res.status).toBe(200);
      await s.tick();
      // Quiet hours (EP-11): the 08:40 send is held until 09:00.
      expect(s.fake.calls).toEqual([]);
      await atNine(s);
      expect(await wishRows(s.h)).toEqual([expect.objectContaining({ sent_by_user_id: s.h.userId, delivery_status: 'sent' })]);
      expect(s.fake.delivered).toHaveLength(1);
      expect(await wishAudit(s.h)).toHaveLength(1);
    }));
  it('EP-33-S9 AC3: Ravi (not opted in) is skipped and Arjun & Kavya (anniversary tomorrow) are not sent today', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      await addWishCustomer(s.h, RAVI);
      await addWishCustomer(s.h, ARJUN_KAVYA);
      await atNine(s);
      expect((await wishRows(s.h)).map((w) => w.customer_code)).toEqual([priya.code]);
      expect(s.fake.delivered.map((d) => d.to)).toEqual(['+919841011111']);
    }));
  it('EP-33-S7: with both wish slots switched off the 9 am run queues and sends nothing', () =>
    withShop(async (s) => {
      await s.h.pool.query(
        'update whatsapp_sender_identities set active = false, wish_default = false where shop_id = $1 and wish_sender_slot is not null',
        [s.h.shop.shopId],
      );
      await addWishCustomer(s.h, PRIYA);
      await atNine(s);
      expect(await runsOf(s.h.pool, s.h.shop, 'wishes-9am')).toEqual([expect.objectContaining({ result: 'ok' })]);
      expect(await wishRows(s.h)).toEqual([]);
      expect(s.fake.calls).toEqual([]);
    }));
  it('EP-33-S9 AC4: with auto-send off the run is ok and sends nothing', () =>
    withShop(
      async (s) => {
        await addWishCustomer(s.h, PRIYA);
        await atNine(s);
        expect(await runsOf(s.h.pool, s.h.shop, 'wishes-9am')).toEqual([expect.objectContaining({ result: 'ok' })]);
        expect(await wishRows(s.h)).toEqual([]);
        expect(s.fake.calls).toEqual([]);
      },
      { autoSend: false },
    ));
  it('EP-33-S9 AC5: two of five sends fail and are retried; each customer gets exactly one wish, and a second run adds nothing', () =>
    withShop(async (s) => {
      const names = ['Anita Rao', 'Bina Shah', 'Chitra Iyer', 'Divya Menon', 'Esha Gupta'];
      for (const [i, name] of names.entries()) {
        await addWishCustomer(s.h, { name, phone: `+91 98410 6000${i}`, dob: `199${i}-03-14`, optedIn: true });
      }
      s.fake.failNext({ kind: 'unavailable' }, { kind: 'unavailable' });
      await atNine(s);
      expect((await wishRows(s.h)).map((w) => w.delivery_status).sort()).toEqual(['failed', 'failed', 'sent', 'sent', 'sent']);
      s.h.clock.advance(30_000);
      await s.tick();
      const rows = await wishRows(s.h);
      expect(rows.map((w) => w.delivery_status)).toEqual(['sent', 'sent', 'sent', 'sent', 'sent']);
      expect(new Set(rows.map((w) => w.customer_code)).size).toBe(5);
      expect(s.fake.delivered.map((d) => d.to).sort()).toEqual(names.map((_, i) => `+91984106000${i}`).sort());
      // A forced second 9 am occurrence (no run key claim) finds every wish already sent.
      await scheduleJob(s.h.pool, s.h.shop, { jobName: 'wishes-9am', runKey: '2026-03-14-again', dueAt: s.h.clock.now(), maxAttempts: 3, now: s.h.clock.now() });
      await s.tick();
      expect(await runsOf(s.h.pool, s.h.shop, 'wishes-9am')).toHaveLength(2);
      expect(await wishRows(s.h)).toHaveLength(5);
      expect(s.fake.delivered).toHaveLength(5);
      expect(await wishAudit(s.h)).toHaveLength(5);
    }));
  it('EP-33-S5 AC2: Priya opted out at the counter at 08:45, after the queue loaded at 08:30: the 9 am run skips her', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const loaded = await s.h.call('listWishesQueue', {}, { session: s.h.session });
      expect((loaded.body.items as Array<Record<string, unknown>>)[0]).toMatchObject({ optedIn: true });
      s.h.clock.set(new Date('2026-03-14T03:15:00Z'));
      const out = await s.h.call('recordConsent', { customerId: priya.code, kind: 'opt_out', source: 'counter' }, { session: s.h.session });
      expect(out.status).toBe(200);
      await atNine(s);
      expect(await wishRows(s.h)).toEqual([]);
      expect(s.fake.calls).toEqual([]);
    }));
  it('EP-33-S13 AC2: three wishes at 9 am write three wish_sent entries by System "Scheduler"', () =>
    withShop(async (s) => {
      await addWishCustomer(s.h, PRIYA);
      await addWishCustomer(s.h, { name: 'Meera Iyer', phone: '+91 98410 55555', dob: '1990-03-14', optedIn: true });
      await addWishCustomer(s.h, { name: 'Kiran Desai', phone: '+91 98410 66660', anniversary: '2012-03-14', optedIn: true });
      await atNine(s);
      const entries = await wishAudit(s.h);
      expect(entries).toHaveLength(3);
      for (const e of entries) expect(e).toMatchObject({ actor_id: null, actor_name: 'Scheduler', actor_role: 'system', kind: 'wish_sent' });
    }));
  it('EP-13-S7 AC1: Sanjay switches auto-send on and the next wishes run sends Priya\'s birthday wish', () =>
    withShop(
      async (s) => {
        await addWishCustomer(s.h, PRIYA);
        const { rows } = await s.h.pool.query<{ version: number }>('select version from settings where shop_id = $1', [s.h.shop.shopId]);
        const on = await s.h.asOwner('setSetting', { key: 'autoSendWishes', value: true, version: rows[0].version });
        expect(on.status).toBe(200);
        await atNine(s);
        expect(s.fake.delivered.map((d) => d.text)).toEqual([fillWishName(BIRTHDAY_TEXT, 'Priya Malhotra')]);
      },
      { autoSend: false },
    ));
  it('EP-12-S10 AC2: after Priya\'s STOP reply switched her consent off, the 9 am run sends her nothing', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      await stopFrom(s.h, priya, '2026-03-13T15:00:00Z');
      await atNine(s);
      expect(await wishRows(s.h)).toEqual([]);
      expect(s.fake.calls).toEqual([]);
    }));
  it('EP-17-S6 AC3: Ravi\'s consent recorded with source form makes his birthday eligible for the 9 am send', () =>
    withShop(async (s) => {
      const ravi = await addWishCustomer(s.h, RAVI);
      const consent = await s.h.call('recordConsent', { customerId: ravi.code, kind: 'opt_in', source: 'form' }, { session: s.h.session });
      expect(consent.status).toBe(200);
      await atNine(s);
      expect(s.fake.delivered.map((d) => d.text)).toEqual([fillWishName(BIRTHDAY_TEXT, 'Ravi Shankar')]);
    }));
  it('EP-17-S7 AC1: Rajesh records Priya\'s opt-out at the counter at 08:30 and the 9 am run sends her nothing', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const out = await s.h.call('recordConsent', { customerId: priya.code, kind: 'opt_out', source: 'counter' }, { session: s.h.session });
      expect(out.status).toBe(200);
      await atNine(s);
      expect(await wishRows(s.h)).toEqual([]);
      expect(s.fake.calls).toEqual([]);
    }));
});
