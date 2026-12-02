/**
 * Send wishes now (EP-33-S4), the consent check at send (S5), one wish per customer, occasion and
 * year (S10) and the wish_sent entry (S13), over HTTP as Rajesh Verma at 08:30 on 14 March 2026
 * in the shop. The wish-send job runs through the scheduler with a FakeWhatsAppProvider.
 */
import { fillWishName } from '@goldsmith/shared';
import { expect, it } from 'vitest';
import { recordConsentEvent } from '../../src/customers/record-consent.js';
import { withTransaction } from '../../src/db/transaction.js';
import { notApprovedSentence } from '../../src/whatsapp/outbound.js';
import { wishSendJob } from '../../src/wishes/wish-send-job.js';
import { appRolePool, describeDb, expectPgError } from '../db/db-test-helpers.js';
import { makeScheduler } from '../jobs/job-test-helpers.js';
import { newSession } from '../support/api-harness.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import { DEFAULT_SENDER_REF, outboundOf } from '../whatsapp/whatsapp-test-helpers.js';
import {
  ANNIVERSARY_TEXT,
  ARJUN_KAVYA,
  addWishCustomer,
  approveWishTemplates,
  BIRTHDAY_TEXT,
  outboundDeps,
  PRIYA,
  RAJESH_SLOT,
  RAVI,
  runWishJobs,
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
}
/** A shop of its own with both slots set (Sanjay on slot 1, the default) and the templates approved. */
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
type Item = { customerId: string; occasion: 'birthday' | 'anniversary' };
const send = (h: WishesHarness, items: Item[], extra: Record<string, unknown> = {}, opts: { session?: string; idempotencyKey?: string } = {}) =>
  h.call('sendWishes', { items, ...extra }, { session: opts.session ?? h.session, idempotencyKey: opts.idempotencyKey });
const birthday = (customerId: string): Item => ({ customerId, occasion: 'birthday' });
const run = (s: Setup) => runWishJobs(s.h, outboundDeps(s.h, s.fake));
describeDb('Send wishes now (EP-33-S4, S5, S10, S13)', () => {
  it('EP-33-S4 AC1: Rajesh sends Priya her birthday wish from slot 1 (Sanjay); the approved template goes out with "Priya"', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const res = await send(s.h, [birthday(priya.code)], { senderSlot: 1 });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        ok: true,
        results: [{ customerId: priya.code, occasion: 'birthday', outcome: 'queued', message: null, wishId: 'WS-2026-00001' }],
      });
      expect(await wishRows(s.h)).toEqual([
        expect.objectContaining({
          code: 'WS-2026-00001',
          customer_code: priya.code,
          kind: 'birthday',
          occasion_year: 2026,
          delivery_status: 'queued',
          sent_by_user_id: s.h.userId,
          sender_slot: 1,
          template_version: 1,
        }),
      ]);
      // Nothing reached the provider inside the request.
      expect(s.fake.calls).toEqual([]);
      await run(s);
      expect(s.fake.delivered).toEqual([
        expect.objectContaining({
          to: '+919841011111',
          from: SANJAY_REF,
          templateName: 'wish_birthday',
          text: fillWishName(BIRTHDAY_TEXT, 'Priya Malhotra'),
        }),
      ]);
      expect(s.fake.delivered[0].text).toContain('Happy birthday Priya!');
      const [row] = await wishRows(s.h);
      expect(row).toMatchObject({ delivery_status: 'sent', provider_message_id: 'wamid.fake.1', failure_reason: null });
      expect(row.sent_at).toEqual(s.h.clock.now());
      const [message] = await outboundOf(s.h.pool, s.h.shop);
      expect(message).toMatchObject({ source_kind: 'wish', source_id: 'WS-2026-00001', idempotency_key: `wish:${priya.code}:birthday:2026` });
    }));
  it('EP-33-S4 AC2: Priya and Ravi (not opted in) sent together: Priya queued, Ravi skipped', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const ravi = await addWishCustomer(s.h, RAVI);
      const res = await send(s.h, [birthday(priya.code), birthday(ravi.code)]);
      expect(res.status).toBe(200);
      expect(res.body.results).toEqual([
        { customerId: priya.code, occasion: 'birthday', outcome: 'queued', message: null, wishId: 'WS-2026-00001' },
        {
          customerId: ravi.code,
          occasion: 'birthday',
          outcome: 'skipped_not_opted_in',
          message: 'Ravi Shankar is not opted in to WhatsApp, so no wish was sent.',
          wishId: null,
        },
      ]);
      await run(s);
      expect(s.fake.delivered.map((d) => d.to)).toEqual(['+919841011111']);
    }));
  it('EP-33-S4 AC3: Arjun & Kavya\'s anniversary is tomorrow: refused, no row', () =>
    withShop(async (s) => {
      const arjun = await addWishCustomer(s.h, ARJUN_KAVYA);
      const res = await send(s.h, [{ customerId: arjun.code, occasion: 'anniversary' }]);
      expect(res.status).toBe(200);
      expect(res.body.results).toEqual([
        {
          customerId: arjun.code,
          occasion: 'anniversary',
          outcome: 'refused',
          message: 'This occasion is tomorrow. It can be sent on the day.',
          wishId: null,
        },
      ]);
      // A birthday Arjun & Kavya do not have today is refused too.
      const none = await send(s.h, [birthday(arjun.code)]);
      expect((none.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({
        outcome: 'refused',
        message: 'Arjun & Kavya has no birthday today, so no wish was sent.',
      });
      expect(await wishRows(s.h)).toEqual([]);
      expect(await wishAudit(s.h)).toEqual([]);
    }));
  it('EP-33-S4 AC4: a retry with the same Idempotency-Key creates and sends nothing more', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const first = await send(s.h, [birthday(priya.code)], {}, { idempotencyKey: 'send-priya-1' });
      const retry = await send(s.h, [birthday(priya.code)], {}, { idempotencyKey: 'send-priya-1' });
      expect(first.status).toBe(200);
      expect(retry.status).toBe(200);
      expect((retry.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({
        outcome: 'already_wished',
        message: 'already wished this year',
        wishId: null,
      });
      await run(s);
      expect(await wishRows(s.h)).toHaveLength(1);
      expect(s.fake.calls).toHaveLength(1);
    }));
  it('EP-33-S4 AC5: after the send, the queue shows Priya as sent and no longer offers Send now', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      await send(s.h, [birthday(priya.code)], { senderSlot: 1 });
      await run(s);
      const queue = await s.h.call('listWishesQueue', {}, { session: s.h.session });
      const row = (queue.body.items as Array<Record<string, unknown>>).find((i) => i.customerId === priya.code);
      expect(row).toMatchObject({
        action: 'sent',
        wish: {
          id: 'WS-2026-00001',
          status: 'sent',
          sentAt: '2026-03-14T03:30:00.000Z',
          sentAtLocal: '2026-03-14T09:00:00.000+05:30',
          failureReason: null,
          senderName: 'Sanjay (Owner)',
        },
      });
    }));
  it('EP-33-S4: with the template not approved the send is refused with the EP-12 sentence and no row', () =>
    withShop(
      async (s) => {
        const priya = await addWishCustomer(s.h, PRIYA);
        const res = await send(s.h, [birthday(priya.code)]);
        expect((res.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({
          outcome: 'refused',
          message: notApprovedSentence('wish_birthday'),
        });
        expect(await wishRows(s.h)).toEqual([]);
      },
      { approved: false },
    ));
  it('EP-11 quiet hours: a Send now at 08:30 is queued and reaches the provider at 09:00', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const res = await send(s.h, [birthday(priya.code)]);
      expect((res.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ outcome: 'queued', wishId: 'WS-2026-00001' });
      const { rows: jobs } = await s.h.pool.query(`select due_at from pending_jobs where shop_id = $1 and job_name = 'wish-send'`, [s.h.shop.shopId]);
      expect(jobs).toEqual([{ due_at: new Date('2026-03-14T03:30:00Z') }]);
      // 08:59: still held (the scheduler directly; runWishJobs would move the clock to 09:00).
      const job = wishSendJob({ outbound: outboundDeps(s.h, s.fake), log: () => {} });
      s.h.clock.set(new Date('2026-03-14T03:29:00Z'));
      await makeScheduler(s.h.pool, s.h.clock, s.h.shop, [job]).tick();
      expect(s.fake.calls).toEqual([]);
      expect((await wishRows(s.h))[0]).toMatchObject({ delivery_status: 'queued' });
      s.h.clock.set(new Date('2026-03-14T03:30:00Z'));
      await makeScheduler(s.h.pool, s.h.clock, s.h.shop, [job]).tick();
      expect(s.fake.delivered).toHaveLength(1);
      expect((await wishRows(s.h))[0]).toMatchObject({ delivery_status: 'sent', sent_at: new Date('2026-03-14T03:30:00Z') });
    }));
  it('EP-11 quiet hours: a Send now at 21:00 or later is refused with the sentence; no row, audit or provider call', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      // 20:59 is still allowed; the check below is at 21:00 and 23:30 on the occasion day.
      for (const at of ['2026-03-14T15:30:00Z', '2026-03-14T18:00:00Z']) {
        s.h.clock.set(new Date(at));
        const res = await send(s.h, [birthday(priya.code)]);
        expect(res.status).toBe(200);
        expect(res.body.results).toEqual([
          {
            customerId: priya.code,
            occasion: 'birthday',
            outcome: 'refused',
            message: 'WhatsApp quiet hours run from 21:00 to 09:00, so no wish was sent.',
            wishId: null,
          },
        ]);
      }
      await runWishJobs(s.h, outboundDeps(s.h, s.fake));
      expect(await wishRows(s.h)).toEqual([]);
      expect(await wishAudit(s.h)).toEqual([]);
      expect(s.fake.calls).toEqual([]);
      s.h.clock.set(new Date('2026-03-14T15:29:00Z'));
      const before = await send(s.h, [birthday(priya.code)]);
      expect((before.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ outcome: 'queued' });
      await runWishJobs(s.h, outboundDeps(s.h, s.fake));
      expect(s.fake.delivered).toHaveLength(1);
    }));
  it('EP-33-S7: with both wish slots switched off, Send now is refused and nothing goes from the EP-12 default sender', async () => {
    const h = await startWishesHarness();
    const fake = new FakeWhatsAppProvider();
    try {
      await setSlots(h, { 1: { ...SANJAY_SLOT, active: false, isDefault: false }, 2: { ...RAJESH_SLOT, active: false } });
      await approveWishTemplates(h, fake);
      const priya = await addWishCustomer(h, PRIYA);
      const res = await send(h, [birthday(priya.code)]);
      expect(res.body.results).toEqual([
        { customerId: priya.code, occasion: 'birthday', outcome: 'refused', message: 'No wish sender is switched on, so no wish was sent.', wishId: null },
      ]);
      h.clock.set(new Date('2026-03-14T03:30:00Z'));
      await runWishJobs(h, outboundDeps(h, fake));
      expect(await wishRows(h)).toEqual([]);
      expect(fake.calls).toEqual([]);
    } finally {
      await h.close();
    }
  });
  it('EP-33-S4: with no wish slot set the wish goes from the EP-12 default sender', async () => {
    const h = await startWishesHarness();
    const fake = new FakeWhatsAppProvider();
    try {
      await setSlots(h, {});
      await approveWishTemplates(h, fake);
      const priya = await addWishCustomer(h, PRIYA);
      await send(h, [birthday(priya.code)]);
      await runWishJobs(h, outboundDeps(h, fake));
      expect(fake.delivered.map((d) => d.from)).toEqual([DEFAULT_SENDER_REF]);
      expect((await wishRows(h))[0]).toMatchObject({ delivery_status: 'sent' });
    } finally {
      await h.close();
    }
  });
  it('EP-33-S5 AC1: Ravi is not opted in: skipped, no wishes row and no provider call', () =>
    withShop(async (s) => {
      const ravi = await addWishCustomer(s.h, RAVI);
      const res = await send(s.h, [birthday(ravi.code)]);
      expect((res.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ outcome: 'skipped_not_opted_in' });
      await run(s);
      expect(await wishRows(s.h)).toEqual([]);
      expect(s.fake.calls).toEqual([]);
    }));
  it('EP-33-S5 AC3: Priya replied STOP after the screen loaded: Send now skips her with the sentence', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const loaded = await s.h.call('listWishesQueue', {}, { session: s.h.session });
      expect((loaded.body.items as Array<Record<string, unknown>>)[0]).toMatchObject({ action: 'send_now' });
      await withTransaction(s.h.pool, (client) =>
        recordConsentEvent(client, s.h.shop, {
          customerId: priya.id,
          customerCode: priya.code,
          kind: 'opt_out',
          source: 'whatsapp_reply',
          actor: { kind: 'system', name: 'WhatsApp intake' },
          at: new Date('2026-03-14T03:01:00Z'),
          reason: 'STOP',
        }),
      );
      s.h.clock.set(new Date('2026-03-14T03:02:00Z'));
      const res = await send(s.h, [birthday(priya.code)]);
      expect((res.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({
        outcome: 'skipped_not_opted_in',
        message: 'Priya Malhotra is not opted in to WhatsApp, so no wish was sent.',
      });
      await run(s);
      expect(s.fake.calls).toEqual([]);
    }));
  it('EP-33-S5 AC4: Ravi opts in at the counter at 11:00 and his wish at 11:05 is sent', () =>
    withShop(async (s) => {
      const ravi = await addWishCustomer(s.h, RAVI);
      const skipped = await send(s.h, [birthday(ravi.code)]);
      expect((skipped.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ outcome: 'skipped_not_opted_in' });
      s.h.clock.set(new Date('2026-03-14T05:30:00Z'));
      const consent = await s.h.call('recordConsent', { customerId: ravi.code, kind: 'opt_in', source: 'counter' }, { session: s.h.session });
      expect(consent.status).toBe(200);
      s.h.clock.set(new Date('2026-03-14T05:35:00Z'));
      const res = await send(s.h, [birthday(ravi.code)]);
      expect((res.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ outcome: 'queued', wishId: 'WS-2026-00001' });
      await run(s);
      expect(s.fake.delivered.map((d) => d.text)).toEqual([fillWishName(BIRTHDAY_TEXT, 'Ravi Shankar')]);
    }));
  it('EP-33-S10 AC1: a second Send now after the wish went out answers "already wished this year" and sends nothing', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      await send(s.h, [birthday(priya.code)]);
      await run(s);
      const again = await send(s.h, [birthday(priya.code)]);
      expect(again.body.results).toEqual([
        { customerId: priya.code, occasion: 'birthday', outcome: 'already_wished', message: 'already wished this year', wishId: null },
      ]);
      await run(s);
      expect(s.fake.calls).toHaveLength(1);
      expect(await wishRows(s.h)).toHaveLength(1);
    }));
  it('EP-33-S10 AC2: Rajesh and the owner send Priya\'s wish at the same moment: one row, one provider send', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      const [a, b] = await Promise.all([
        send(s.h, [birthday(priya.code)]),
        send(s.h, [birthday(priya.code)], {}, { session: s.h.owner }),
      ]);
      expect(a.status).toBe(200);
      expect(b.status).toBe(200);
      const outcomes = [a, b].map((r) => (r.body.results as Array<Record<string, unknown>>)[0].outcome).sort();
      expect(outcomes).toEqual(['already_wished', 'queued']);
      await run(s);
      expect(await wishRows(s.h)).toHaveLength(1);
      expect(s.fake.delivered).toHaveLength(1);
    }));
  it('EP-33-S10 AC3: wished for her 2026 birthday, Priya can be wished again in 2027', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      await send(s.h, [birthday(priya.code)]);
      await run(s);
      s.h.clock.set(new Date('2027-03-14T03:00:00Z'));
      // The harness sessions end in November 2026; Rajesh signs in again in 2027.
      const session = await newSession(s.h.pool, s.h.shop, s.h.userId, { expiresAt: new Date('2027-03-15T00:00:00Z') });
      const res = await send(s.h, [birthday(priya.code)], {}, { session });
      expect((res.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ outcome: 'queued', wishId: 'WS-2027-00001' });
      await run(s);
      expect((await wishRows(s.h)).map((w) => [w.occasion_year, w.delivery_status])).toEqual([
        [2026, 'sent'],
        [2027, 'sent'],
      ]);
      expect(s.fake.delivered).toHaveLength(2);
    }));
  it('EP-33-S10 AC4: an anniversary wish this year does not stop a birthday wish on the same day', () =>
    withShop(async (s) => {
      const arjun = await addWishCustomer(s.h, { ...ARJUN_KAVYA, dob: '1985-03-14', anniversary: '2015-03-14' });
      await send(s.h, [{ customerId: arjun.code, occasion: 'anniversary' }]);
      const res = await send(s.h, [birthday(arjun.code)]);
      expect((res.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ outcome: 'queued' });
      await run(s);
      expect((await wishRows(s.h)).map((w) => w.kind).sort()).toEqual(['anniversary', 'birthday']);
      expect(s.fake.delivered.map((d) => d.text).sort()).toEqual(
        [fillWishName(ANNIVERSARY_TEXT, 'Arjun & Kavya'), fillWishName(BIRTHDAY_TEXT, 'Arjun & Kavya')].sort(),
      );
    }));
  it('EP-33-S10 AC5, S12 AC3: a failed wish is sent again on the same row with the same provider key', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      s.fake.failNext({ kind: 'unavailable' });
      await send(s.h, [birthday(priya.code)]);
      await run(s);
      const [failed] = await wishRows(s.h);
      expect(failed).toMatchObject({ code: 'WS-2026-00001', delivery_status: 'failed' });
      expect(failed.failure_reason).toContain('provider unavailable');
      const queue = await s.h.call('listWishesQueue', {}, { session: s.h.session });
      expect((queue.body.items as Array<Record<string, unknown>>)[0]).toMatchObject({
        action: 'send_now',
        wish: { id: 'WS-2026-00001', status: 'failed' },
      });
      // Send now on the failed wish reuses its row.
      const again = await send(s.h, [birthday(priya.code)]);
      expect((again.body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ outcome: 'queued', wishId: 'WS-2026-00001' });
      await run(s);
      // The job's own backoff retry finds the wish sent and does nothing.
      s.h.clock.advance(60_000);
      await run(s);
      expect(await wishRows(s.h)).toEqual([
        expect.objectContaining({ code: 'WS-2026-00001', delivery_status: 'sent', failure_reason: null }),
      ]);
      expect(s.fake.delivered).toHaveLength(1);
      const keys = (await outboundOf(s.h.pool, s.h.shop)).map((m) => [m.idempotency_key, m.status]);
      expect(keys).toEqual([
        [`wish:${priya.code}:birthday:2026`, 'failed'],
        [`wish:${priya.code}:birthday:2026`, 'sent'],
      ]);
      // One wish_sent for the wish (S13 AC1); the second Send now writes wish_resent.
      const { rows: entries } = await s.h.pool.query(
        `select kind, entity_id, actor_name, summary from audit_entries
          where shop_id = $1 and kind in ('wish_sent', 'wish_resent') order by at, kind = 'wish_resent'`,
        [s.h.shop.shopId],
      );
      expect(entries).toEqual([
        { kind: 'wish_sent', entity_id: 'WS-2026-00001', actor_name: 'Rajesh Verma', summary: `Birthday wish WS-2026-00001 for ${priya.code} queued` },
        { kind: 'wish_resent', entity_id: 'WS-2026-00001', actor_name: 'Rajesh Verma', summary: `Birthday wish WS-2026-00001 for ${priya.code} queued again` },
      ]);
    }));
  it('EP-33-S12 AC3: a temporary provider failure is retried by the EP-10 backoff on the same row', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      s.fake.failNext({ kind: 'timeout' });
      await send(s.h, [birthday(priya.code)]);
      await run(s);
      expect((await wishRows(s.h))[0]).toMatchObject({ delivery_status: 'failed', failure_reason: 'timeout' });
      s.h.clock.advance(30_000);
      await run(s);
      expect(await wishRows(s.h)).toEqual([expect.objectContaining({ code: 'WS-2026-00001', delivery_status: 'sent' })]);
      expect(s.fake.delivered).toHaveLength(1);
    }));
  it('EP-33-S13 AC1: one wish_sent entry with actor Rajesh, the wish id, customer, occasion, slot and version, and no phone, name or text', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      await send(s.h, [birthday(priya.code)], { senderSlot: 1 });
      const entries = await wishAudit(s.h);
      expect(entries).toEqual([
        expect.objectContaining({
          actor_id: s.h.userId,
          actor_name: 'Rajesh Verma',
          actor_role: 'staff',
          kind: 'wish_sent',
          entity_type: 'wish',
          entity_id: 'WS-2026-00001',
          before_value: null,
          after_value: { customerId: priya.code, occasion: 'birthday', occasionYear: 2026, senderSlot: 1, templateVersion: 1 },
        }),
      ]);
      const text = JSON.stringify(entries);
      expect(text).not.toMatch(/98410|Priya|Happy/);
    }));
  it('EP-33-S13 AC5: the wish_sent entry cannot be changed or deleted', () =>
    withShop(async (s) => {
      const priya = await addWishCustomer(s.h, PRIYA);
      await send(s.h, [birthday(priya.code)]);
      const [entry] = await wishAudit(s.h);
      const app = appRolePool(2);
      try {
        await expectPgError(app.query(`update audit_entries set summary = 'changed' where id = $1`, [entry.id]), '42501');
        await expectPgError(app.query('delete from audit_entries where id = $1', [entry.id]), '42501');
      } finally {
        await app.end();
      }
      expect(await wishAudit(s.h)).toHaveLength(1);
    }));
  it('EP-33-S7 AC5: a send from slot 2 while it is switched off is refused (422 rule_refused) and changes nothing', () =>
    withShop(async (s) => {
      await setSlots(s.h, { 1: SANJAY_SLOT, 2: { ...RAJESH_SLOT, active: false } });
      const priya = await addWishCustomer(s.h, PRIYA);
      const res = await send(s.h, [birthday(priya.code)], { senderSlot: 2 });
      expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: 'Sender 2 is not switched on for wishes.' } });
      expect(await wishRows(s.h)).toEqual([]);
    }));
  it('EP-33-S4: an empty selection is a validation error (400); a karigar is refused (403 forbidden)', () =>
    withShop(async (s) => {
      const empty = await send(s.h, []);
      expect(empty.status).toBe(400);
      expect(empty.body.code).toBe('validation');
      const priya = await addWishCustomer(s.h, PRIYA);
      const karigar = await send(s.h, [birthday(priya.code)], {}, { session: s.h.karigar });
      expect(karigar.status).toBe(403);
      expect(karigar.body.code).toBe('forbidden');
      expect(await wishRows(s.h)).toEqual([]);
    }));
});
