/**
 * Send Broadcast (EP-34-S7, EP-39-S6 AC1 AC2 AC5) over HTTP as Rajesh Verma on a clock the test
 * moves, with a FakeWhatsAppProvider (never Meta). The broadcast-send job runs through the
 * scheduler. 11:30 on 14 March 2026 in the shop is 06:00 UTC.
 */
import { BROADCAST_MESSAGES, fillBroadcastName } from '@goldsmith/shared';
import { expect, it } from 'vitest';
import { notApprovedSentence } from '../../src/whatsapp/outbound.js';
import { describeDb } from '../db/db-test-helpers.js';
import { outboundOf } from '../whatsapp/whatsapp-test-helpers.js';
import {
  addGroup,
  addStockPiece,
  broadcastAudit,
  broadcastOf,
  type BroadcastClockHarness,
  EARLY,
  FESTIVE_TEXT,
  ledgerForOptedIn,
  NIGHT,
  optOut,
  recipientsOf,
  runBroadcastJobs,
  startBroadcastClockHarness,
  storeBroadcastTemplates,
} from './broadcast-test-helpers.js';

async function withShop(fn: (h: BroadcastClockHarness) => Promise<void>, opts: { approved?: boolean } = {}): Promise<void> {
  const h = await startBroadcastClockHarness();
  try {
    await storeBroadcastTemplates(h, opts.approved === false ? 'pending' : 'approved', h.fake);
    await fn(h);
  } finally {
    await h.close();
  }
}

/** Give every customer of the shop a distinct first name ("Name7 Kumar"), by code order. */
async function nameCustomers(h: BroadcastClockHarness): Promise<void> {
  await h.pool.query(
    `update customers c set name = 'Name' || x.n || ' Kumar'
       from (select id, row_number() over (order by code) as n from customers where shop_id = $1) x
      where c.shop_id = $1 and c.id = x.id`,
    [h.shop.shopId],
  );
}

const draftOf = async (h: BroadcastClockHarness, body: Record<string, unknown>) => {
  const res = await h.asStaff('createBroadcastDraft', body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const read = await h.asStaff('readBroadcastDraft', { broadcastId: res.body.id });
  return { id: res.body.id as string, version: read.body.version as number };
};
const send = (h: BroadcastClockHarness, d: { id: string; version: number }, key = `key-${d.id}`) =>
  h.asStaff('sendBroadcast', { broadcastId: d.id, version: d.version }, key);

describeDb('Send Broadcast (EP-34-S7)', () => {
  it('epic AC1, S7 AC1, AC5: 86 opted-in VIP Bridal customers and 3 pieces: 86 rows, 86 messages with their first name, nothing to the 4 not opted in', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 86, notOptedIn: 4 });
      await addGroup(h, 'Regular', { optedIn: 5, notOptedIn: 0 });
      await nameCustomers(h);
      await ledgerForOptedIn(h);
      for (const tag of ['TAG-8841', 'TAG-8802', 'TAG-7521']) await addStockPiece(h, { tag, photo: false });
      const draft = await draftOf(h, { audience: 'VIP Bridal', templateId: 'festive', pieceIds: ['TAG-8841', 'TAG-8802', 'TAG-7521'] });
      const res = await send(h, draft);
      expect(res).toEqual({ status: 200, body: { ok: true, id: draft.id } });

      // Committed and queued: sending, 86 queued rows, the counts, nothing at the provider yet.
      expect(await broadcastOf(h, draft.id)).toMatchObject({ status: 'sending', recipient_count: 86, skipped_count: 4 });
      const queued = await recipientsOf(h, draft.id);
      expect(queued).toHaveLength(86);
      expect(new Set(queued.map((r) => r.send_status))).toEqual(new Set(['queued']));
      expect(h.fake.calls).toEqual([]);
      const jobs = await h.pool.query(`select run_key, payload from pending_jobs where shop_id = $1 and job_name = 'broadcast-send' order by run_key`, [h.shop.shopId]);
      expect(jobs.rows.map((r) => r.run_key)).toEqual([`${draft.id}:0`, `${draft.id}:1`]);
      expect(JSON.stringify(jobs.rows)).not.toMatch(/#t=|showcase|Namaste|\+91/);

      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(86);
      const customers = await h.pool.query<{ code: string; name: string; phone: string; opted_in: boolean }>(
        `select code, name, phone, opted_in from customers where shop_id = $1 and customer_group = 'VIP Bridal'`,
        [h.shop.shopId],
      );
      const byPhone = new Map(customers.rows.map((c) => [`+${c.phone.replace(/\D/g, '')}`, c]));
      for (const d of h.fake.delivered) {
        const customer = byPhone.get(d.to);
        expect(customer?.opted_in, d.to).toBe(true);
        expect(d.templateName).toBe('broadcast_festive_pieces');
        expect(d.text?.startsWith(fillBroadcastName(FESTIVE_TEXT, customer?.name ?? ''))).toBe(true);
        expect(d.text).toMatch(/\nSee the pieces: http:\/\/localhost:3000\/showcase#t=[\w-]{43}$/);
      }
      expect(new Set(h.fake.delivered.map((d) => d.to)).size).toBe(86);
      const notOptedIn = customers.rows.filter((c) => !c.opted_in).map((c) => `+${c.phone.replace(/\D/g, '')}`);
      expect(h.fake.delivered.some((d) => notOptedIn.includes(d.to))).toBe(false);

      // Then sent, with the counts kept; every row sent with a provider id.
      expect(await broadcastOf(h, draft.id)).toMatchObject({ status: 'sent', recipient_count: 86, skipped_count: 4 });
      expect((await broadcastOf(h, draft.id)).sent_at).toEqual(h.clock.now());
      const rows = await recipientsOf(h, draft.id);
      expect(new Set(rows.map((r) => r.send_status))).toEqual(new Set(['sent']));
      expect(rows.every((r) => r.provider_message_id !== null)).toBe(true);

      // The stored messages hold the showcase code, never the link; no price anywhere.
      const stored = await outboundOf(h.pool, h.shop);
      expect(stored).toHaveLength(86);
      expect(stored[0]).toMatchObject({ source_kind: 'broadcast', source_id: draft.id });
      expect(JSON.stringify(stored)).not.toMatch(/#t=|showcase#/);
      expect(JSON.stringify(stored)).toContain('SC-2026-0001');
      expect(JSON.stringify([stored, h.fake.delivered])).not.toMatch(/price|rupee|₹|\bRs\b|\binr\b/i);
      const showcase = await h.pool.query(`select code, audience_group, sent_at, public_link_token_hash, link_seq from showcases where shop_id = $1`, [h.shop.shopId]);
      expect(showcase.rows).toEqual([
        { code: 'SC-2026-0001', audience_group: 'VIP Bridal', sent_at: h.clock.now(), public_link_token_hash: expect.stringMatching(/^[0-9a-f]{64}$/), link_seq: 1 },
      ]);
    }));

  it('S7 AC2: an empty message is refused with "Write the message." and nothing is written', () =>
    withShop(async (h) => {
      await addGroup(h, 'Regular', { optedIn: 3, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const none = await draftOf(h, { audience: 'Regular' });
      const blank = await draftOf(h, { audience: 'Regular', templateId: 'blank' });
      for (const d of [none, blank]) {
        const res = await send(h, d);
        expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.writeMessage } });
      }
      expect((await broadcastOf(h, none.id)).status).toBe('draft');
      expect(await recipientsOf(h, none.id)).toEqual([]);
      expect(await runBroadcastJobs(h)).toBe(0);
      expect(h.fake.calls).toEqual([]);
    }));

  it('a template that is not approved (or not registered) is refused with its name; the pieces variant is the one checked', () =>
    withShop(
      async (h) => {
        await addGroup(h, 'Regular', { optedIn: 3, notOptedIn: 0 });
        await ledgerForOptedIn(h);
        await addStockPiece(h, { tag: 'TAG-1001' });
        const plain = await draftOf(h, { audience: 'Regular', templateId: 'festive' });
        const withPiece = await draftOf(h, { audience: 'Regular', templateId: 'new', pieceIds: ['TAG-1001'] });
        expect((await send(h, plain)).body).toEqual({ code: 'rule_refused', message: notApprovedSentence('broadcast_festive') });
        expect((await send(h, withPiece)).body).toEqual({ code: 'rule_refused', message: notApprovedSentence('broadcast_new_pieces') });
        await h.pool.query(`delete from whatsapp_templates where shop_id = $1 and name = 'broadcast_new_pieces'`, [h.shop.shopId]);
        expect((await send(h, withPiece)).body).toEqual({ code: 'rule_refused', message: notApprovedSentence('broadcast_new_pieces') });
        expect(await recipientsOf(h, plain.id)).toEqual([]);
      },
      { approved: false },
    ));

  it('S7 AC3: everyone opted out is refused with "Nobody opted-in is in that audience."', () =>
    withShop(async (h) => {
      await addGroup(h, 'Wholesale', { optedIn: 0, notOptedIn: 4 });
      const d = await draftOf(h, { audience: 'Wholesale', templateId: 'new' });
      const res = await send(h, d);
      expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.nobodyOptedIn } });
      expect((await broadcastOf(h, d.id)).status).toBe('draft');
      expect(await broadcastAudit(h, 'broadcast_sent')).toEqual([]);
    }));

  it('a draft with no audience (from the ageing alert) is refused until one is picked', () =>
    withShop(async (h) => {
      const d = await draftOf(h, { audience: 'Regular', templateId: 'new' });
      await h.pool.query('update broadcasts set audience = null where shop_id = $1 and code = $2', [h.shop.shopId, d.id]);
      const res = await send(h, { id: d.id, version: 2 });
      expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.pickAudience } });
    }));

  it('S7 AC4: a retry with the same Idempotency-Key makes one broadcast and one message per customer', () =>
    withShop(async (h) => {
      await addGroup(h, 'Regular', { optedIn: 4, notOptedIn: 1 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h, { audience: 'Regular', templateId: 'new' });
      const first = await send(h, d, 'retry-key-1');
      const again = await send(h, d, 'retry-key-1');
      expect(first.status).toBe(200);
      expect(again).toEqual({ status: 200, body: { ok: true, id: d.id } });
      await runBroadcastJobs(h);
      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(4);
      expect(new Set(h.fake.delivered.map((x) => x.to)).size).toBe(4);
      expect(await broadcastAudit(h, 'broadcast_sent')).toHaveLength(1);
      expect((await h.pool.query('select count(*)::int as n from broadcast_recipients where shop_id = $1', [h.shop.shopId])).rows[0].n).toBe(4);
      // A plain repeat with another key finds it sent.
      expect((await send(h, d, 'another-key')).body).toEqual({ code: 'rule_refused', message: BROADCAST_MESSAGES.alreadySent });
    }));

  it('a send that carries an older version of the draft is a conflict', () =>
    withShop(async (h) => {
      await addGroup(h, 'Regular', { optedIn: 2, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h, { audience: 'Regular', templateId: 'new' });
      // Another save moves the draft to version 2; the send still carries version 1.
      expect((await h.asStaff('updateBroadcastDraft', { broadcastId: d.id, version: d.version, audience: 'Regular' })).status).toBe(200);
      const res = await send(h, d);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: 'conflict' });
      expect((await broadcastOf(h, d.id)).status).toBe('draft');
    }));

  it('EP-39-S6 AC1, AC2, AC5: a customer who opts out after Send and before the job is skipped as "opted out"; sent plus skipped is the audience', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 5, notOptedIn: 1 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h, { audience: 'VIP Bridal', templateId: 'new' });
      expect((await send(h, d)).status).toBe(200);
      const { rows } = await h.pool.query<{ id: string; code: string }>(
        `select id, code from customers where shop_id = $1 and opted_in order by code limit 1`,
        [h.shop.shopId],
      );
      await optOut(h, rows[0].id);
      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(4);
      const all = await recipientsOf(h, d.id);
      expect(all.find((r) => r.customer_code === rows[0].code)).toMatchObject({ send_status: 'skipped', skip_reason: 'opted out', provider_message_id: null });
      const sent = all.filter((r) => r.send_status === 'sent').length;
      const view = await broadcastOf(h, d.id);
      expect(view).toMatchObject({ status: 'sent', recipient_count: 5, skipped_count: 2 });
      expect(sent + (view.skipped_count ?? 0)).toBe(6);
    }));

  it('quiet hours: a send at 21:00 is refused; one at 08:30 is accepted and its job is due 09:00', () =>
    withShop(async (h) => {
      await addGroup(h, 'Regular', { optedIn: 3, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h, { audience: 'Regular', templateId: 'new' });
      h.clock.set(new Date(NIGHT));
      expect(await send(h, d)).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.quietHours } });
      expect((await broadcastOf(h, d.id)).status).toBe('draft');
      expect(await recipientsOf(h, d.id)).toEqual([]);

      h.clock.set(new Date(EARLY));
      expect((await send(h, d)).status).toBe(200);
      const due = await h.pool.query<{ due_at: Date }>(`select due_at from pending_jobs where shop_id = $1 and job_name = 'broadcast-send'`, [h.shop.shopId]);
      expect(due.rows.map((r) => r.due_at.toISOString())).toEqual(['2026-03-14T03:30:00.000Z']);
      expect(await runBroadcastJobs(h)).toBe(0);
      expect(h.fake.calls).toEqual([]);
      h.clock.set(new Date('2026-03-14T03:30:00.000Z'));
      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(3);
    }));

  it('S7 availability: a provider failure on some recipients fails those rows only; the rest go out and a retry sends the failed ones', () =>
    withShop(async (h) => {
      await addGroup(h, 'Regular', { optedIn: 5, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h, { audience: 'Regular', templateId: 'new' });
      expect((await send(h, d)).status).toBe(200);
      h.fake.failNext({ kind: 'unavailable' }, { kind: 'unavailable' });
      await runBroadcastJobs(h);
      expect(h.fake.calls).toHaveLength(5);
      expect(h.fake.delivered).toHaveLength(3);
      const rows = await recipientsOf(h, d.id);
      expect(rows.filter((r) => r.send_status === 'sent')).toHaveLength(3);
      const failed = rows.filter((r) => r.send_status === 'failed');
      expect(failed).toHaveLength(2);
      expect(failed.every((r) => (r.skip_reason ?? '') !== '' && r.provider_message_id === null)).toBe(true);
      // The job retries with backoff and sends the two that failed, once each.
      h.clock.advance(60 * 60 * 1000);
      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(5);
      expect(new Set(h.fake.delivered.map((x) => x.to)).size).toBe(5);
      expect(new Set((await recipientsOf(h, d.id)).map((r) => r.send_status))).toEqual(new Set(['sent']));
    }));

  it('audit: broadcast_sent holds the audience, counts, piece tags and template, and no phone, message or link', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 3, notOptedIn: 2 });
      await ledgerForOptedIn(h);
      await addStockPiece(h, { tag: 'TAG-8841' });
      const d = await draftOf(h, { audience: 'VIP Bridal', templateId: 'festive', pieceIds: ['TAG-8841'] });
      expect((await send(h, d)).status).toBe(200);
      await runBroadcastJobs(h);
      const [entry] = await broadcastAudit(h, 'broadcast_sent');
      expect(entry).toMatchObject({
        actor_id: h.userId,
        actor_name: 'Rajesh Verma',
        actor_role: 'staff',
        kind: 'broadcast_sent',
        entity_type: 'broadcast',
        entity_id: d.id,
        before_value: null,
        after_value: { audience: 'VIP Bridal', recipientCount: 3, skippedCount: 2, pieceIds: ['TAG-8841'], templateId: 'festive' },
      });
      expect(JSON.stringify(entry)).not.toMatch(/\+91|\d{10}|Namaste|#t=|showcase|token/i);
    }));

  it('a karigar is refused; the owner may send', () =>
    withShop(async (h) => {
      await addGroup(h, 'Regular', { optedIn: 2, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h, { audience: 'Regular', templateId: 'new' });
      const refused = await h.call('sendBroadcast', { broadcastId: d.id, version: d.version }, { session: h.karigar, idempotencyKey: 'k-1' });
      expect(refused.status).toBe(403);
      expect((await broadcastOf(h, d.id)).status).toBe('draft');
      const owner = await h.asOwner('sendBroadcast', { broadcastId: d.id, version: d.version }, 'k-2');
      expect(owner.status).toBe(200);
    }));
});
