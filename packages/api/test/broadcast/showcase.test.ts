/**
 * Catalogue showcase (EP-34-S12, S13) over HTTP as Rajesh Verma on a clock the test moves, with a
 * FakeWhatsAppProvider (never Meta): build a showcase from in-stock pieces, read its pure-gold total
 * with no price, send it to one opted-in customer (one template message with the first name and the
 * link) or to a broadcast audience (through startBroadcast), and the refusals. 11:30 on 14 March
 * 2026 in the shop is 06:00 UTC.
 */
import { BROADCAST_MESSAGES } from '@goldsmith/shared';
import { expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { outboundOf } from '../whatsapp/whatsapp-test-helpers.js';
import {
  addGroup,
  addNamed,
  addStockPiece,
  broadcastAudit,
  type BroadcastClockHarness,
  EARLY,
  ledgerForOptedIn,
  NIGHT,
  optOut,
  runBroadcastJobs,
  startBroadcastClockHarness,
  storeShowcaseTemplate,
  writeCounts,
} from './broadcast-test-helpers.js';
async function withShop(fn: (h: BroadcastClockHarness) => Promise<void>, opts: { approved?: boolean; start?: string } = {}): Promise<void> {
  const h = await startBroadcastClockHarness(opts.start);
  try {
    await storeShowcaseTemplate(h, opts.approved === false ? 'pending' : 'approved', h.fake);
    await fn(h);
  } finally {
    await h.close();
  }
}
/** Text that would show a price: the only "price" allowed is the line "no price shown". */
const PRICE_WORDS = /price|rupee|₹|\bRs\b|\binr\b|value|amount|cost/i;
const withoutNoPriceLine = (body: unknown) => JSON.stringify(body).replaceAll('no price shown', '').replaceAll('noPriceLine', '');
const auditOf = async (h: BroadcastClockHarness, kind: string) =>
  (
    await h.pool.query(`select actor_name, entity_type, entity_id, summary, before_value, after_value from audit_entries where shop_id = $1 and kind = $2 order by at, id`, [
      h.shop.shopId,
      kind,
    ])
  ).rows;
const draftOf = async (h: BroadcastClockHarness, pieceIds: string[]) => {
  const res = await h.asStaff('createShowcaseDraft', { pieceIds });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const read = await h.asStaff('readShowcaseDraft', { showcaseId: res.body.id });
  return { id: res.body.id as string, version: read.body.version as number };
};
const sendTo = (h: BroadcastClockHarness, d: { id: string; version: number }, to: unknown, key = `key-${d.id}`) =>
  h.asStaff('sendShowcase', { showcaseId: d.id, version: d.version, to }, key);
/** Four pieces of 50.0000, 40.0000, 42.7800 and 40.0000 g of pure gold: 1727800 units. */
async function fourPieces(h: BroadcastClockHarness): Promise<string[]> {
  const tags = ['TAG-8841', 'TAG-8802', 'TAG-7521', 'TAG-7001'];
  const pure = [500000, 400000, 427800, 400000];
  for (const [i, tag] of tags.entries()) {
    await addStockPiece(h, { tag, grossUnits: pure[i] + 70000, stoneUnits: 70000, name: `Piece ${tag}`, photo: i === 0 });
  }
  return tags;
}
describeDb('Build a showcase (EP-34-S12)', () => {
  it('epic AC4, S12 AC1: four in-stock pieces read 172.7800 g from the integer sum, with "no price shown" and no price anywhere', () =>
    withShop(async (h) => {
      const tags = await fourPieces(h);
      const created = await h.asStaff('createShowcaseDraft', { pieceIds: tags });
      expect(created).toEqual({ status: 200, body: { ok: true, id: 'SC-2026-0001' } });
      const read = await h.asStaff('readShowcaseDraft', { showcaseId: 'SC-2026-0001' });
      expect(read.status).toBe(200);
      expect(read.body).toMatchObject({
        id: 'SC-2026-0001',
        status: 'draft',
        version: 1,
        totalPureGoldG: '172.7800',
        noPriceLine: 'no price shown',
        audience: null,
        customer: null,
      });
      expect((read.body.pieces as Array<{ id: string }>).map((p) => p.id)).toEqual(tags);
      expect((read.body.pieces as Array<{ pureGoldG: string }>).map((p) => p.pureGoldG)).toEqual(['50.0000', '40.0000', '42.7800', '40.0000']);
      expect(withoutNoPriceLine(read.body)).not.toMatch(PRICE_WORDS);
    }));
  it('S12 AC4: with pricing switched on the read still returns no value field', () =>
    withShop(async (h) => {
      await h.pool.query('update settings set pricing_enabled = true where shop_id = $1', [h.shop.shopId]);
      const d = await draftOf(h, await fourPieces(h));
      const read = await h.asStaff('readShowcaseDraft', { showcaseId: d.id });
      expect(read.body.totalPureGoldG).toBe('172.7800');
      expect(withoutNoPriceLine(read.body)).not.toMatch(PRICE_WORDS);
      const picker = await h.asStaff('listShareablePieces', {});
      expect(JSON.stringify(picker.body)).not.toMatch(PRICE_WORDS);
    }));
  it('S12 AC2: the picker filters on the collection "Kundan"', () =>
    withShop(async (h) => {
      await addStockPiece(h, { tag: 'TAG-1001', collection: 'Antique Kundan', style: 'Choker' });
      await addStockPiece(h, { tag: 'TAG-1002', collection: 'Temple', style: 'Haram' });
      await addStockPiece(h, { tag: 'TAG-1003', collection: 'Bridal Kundan', style: 'Set' });
      const res = await h.asStaff('listShareablePieces', { collection: 'Kundan' });
      expect((res.body.items as Array<{ id: string }>).map((i) => i.id).sort()).toEqual(['TAG-1001', 'TAG-1003']);
    }));
  it('S12 AC5: a weight of 20 to 50 g filters on 200000 to 500000 units, ends included', () =>
    withShop(async (h) => {
      const pure = { 'TAG-2001': 150000, 'TAG-2002': 200000, 'TAG-2003': 350000, 'TAG-2004': 500000, 'TAG-2005': 600000 };
      for (const [tag, units] of Object.entries(pure)) await addStockPiece(h, { tag, grossUnits: units, stoneUnits: 0 });
      const res = await h.asStaff('listShareablePieces', { minWeightG: '20.0000', maxWeightG: '50.0000' });
      expect((res.body.items as Array<{ id: string }>).map((i) => i.id).sort()).toEqual(['TAG-2002', 'TAG-2003', 'TAG-2004']);
    }));
  it('a piece that is not in stock (sold or unknown) is refused by its tag and no showcase is made', () =>
    withShop(async (h) => {
      await addStockPiece(h, { tag: 'TAG-3001' });
      await addStockPiece(h, { tag: 'TAG-3002', status: 'billed' });
      const before = await writeCounts(h);
      for (const tag of ['TAG-3002', 'TAG-0000']) {
        const res = await h.asStaff('createShowcaseDraft', { pieceIds: ['TAG-3001', tag] });
        expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: `${tag} is not in stock, so it cannot be shown.` } });
      }
      expect(await writeCounts(h)).toEqual(before);
    }));
  it('an update replaces the pieces in the given order; an older version is a conflict and nothing is overwritten', () =>
    withShop(async (h) => {
      const tags = await fourPieces(h);
      const d = await draftOf(h, tags.slice(0, 2));
      const first = await h.asStaff('updateShowcaseDraft', { showcaseId: d.id, version: d.version, pieceIds: [tags[3], tags[0]] });
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      expect(first.body.version).toBe(d.version + 1);
      const stale = await h.asStaff('updateShowcaseDraft', { showcaseId: d.id, version: d.version, pieceIds: tags });
      expect(stale.status).toBe(409);
      expect(stale.body).toMatchObject({ code: 'conflict' });
      const read = await h.asStaff('readShowcaseDraft', { showcaseId: d.id });
      expect((read.body.pieces as Array<{ id: string }>).map((p) => p.id)).toEqual([tags[3], tags[0]]);
      expect(read.body.totalPureGoldG).toBe('90.0000');
      // A refused piece leaves the pieces as they were and the version where it was.
      await addStockPiece(h, { tag: 'TAG-4001', status: 'scrapped' });
      const refused = await h.asStaff('updateShowcaseDraft', { showcaseId: d.id, version: first.body.version, pieceIds: ['TAG-4001'] });
      expect(refused.status).toBe(422);
      const again = await h.asStaff('readShowcaseDraft', { showcaseId: d.id });
      expect(again.body).toMatchObject({ version: first.body.version, totalPureGoldG: '90.0000' });
    }));
  it('an unknown showcase is not found and a karigar is refused every showcase operation', () =>
    withShop(async (h) => {
      expect((await h.asStaff('readShowcaseDraft', { showcaseId: 'SC-2026-0099' })).status).toBe(404);
      const bodies: Array<[string, unknown]> = [
        ['createShowcaseDraft', { pieceIds: [] }],
        ['updateShowcaseDraft', { showcaseId: 'SC-2026-0001', version: 1, pieceIds: [] }],
        ['readShowcaseDraft', { showcaseId: 'SC-2026-0001' }],
        ['sendShowcase', { showcaseId: 'SC-2026-0001', version: 1, to: { kind: 'audience', audience: 'All' } }],
        ['listOptedInCustomers', {}],
      ];
      for (const [op, body] of bodies) {
        const res = await h.call(op, body, { session: h.karigar, idempotencyKey: 'k-karigar' });
        expect(res, op).toEqual({ status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } });
      }
    }));
});
describeDb('Pick a customer for "To one person" (EP-34-S13)', () => {
  it('lists only active, opted-in customers by name, searched by name, with no phone', () =>
    withShop(async (h) => {
      await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
      await addNamed(h, 'Anita Rao', 'Regular', true, 'CU-003');
      await addNamed(h, 'Sunita Rao', 'Regular', false, 'CU-004');
      await addNamed(h, 'Meera Rao', 'Regular', true, 'CU-005');
      await h.pool.query(`update customers set status = 'erased' where shop_id = $1 and code = 'CU-005'`, [h.shop.shopId]);
      const all = await h.asStaff('listOptedInCustomers', {});
      expect(all.status).toBe(200);
      expect(all.body.items).toEqual([
        { id: 'CU-003', name: 'Anita Rao', group: 'Regular' },
        { id: 'CU-002', name: 'Priya Malhotra', group: 'VIP Bridal' },
      ]);
      expect(JSON.stringify(all.body)).not.toMatch(/\+91|phone/i);
      const found = await h.asStaff('listOptedInCustomers', { q: 'rao' });
      expect((found.body.items as Array<{ id: string }>).map((i) => i.id)).toEqual(['CU-003']);
      const page = await h.asStaff('listOptedInCustomers', { pageSize: 1 });
      expect(page.body.items).toHaveLength(1);
      const next = await h.asStaff('listOptedInCustomers', { pageSize: 1, cursor: page.body.nextCursor });
      expect(next.body).toMatchObject({ items: [{ id: 'CU-002' }], nextCursor: null });
    }));
});
describeDb('Send a showcase to one person (EP-34-S13)', () => {
  it('AC1: one opted-in customer gets exactly one message with her first name and the link, and no price', () =>
    withShop(async (h) => {
      const { code, id } = await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
      await ledgerForOptedIn(h);
      const d = await draftOf(h, await fourPieces(h));
      const res = await sendTo(h, d, { kind: 'one', customerId: code });
      expect(res).toEqual({ status: 200, body: { ok: true, id: d.id } });
      // Committed and queued: nothing at the provider until the job runs.
      expect(h.fake.calls).toEqual([]);
      const jobs = await h.pool.query(`select run_key, payload from pending_jobs where shop_id = $1 and job_name = 'showcase-send'`, [h.shop.shopId]);
      expect(jobs.rows).toEqual([{ run_key: d.id, payload: { showcaseId: d.id, customerId: 'CU-002', requestedBy: expect.any(String) } }]);
      expect(JSON.stringify(jobs.rows)).not.toMatch(/#t=|http|Namaste|\+91/);
      expect(await runBroadcastJobs(h)).toBe(1);
      expect(h.fake.delivered).toHaveLength(1);
      const [sent] = h.fake.delivered;
      expect(sent.templateName).toBe('broadcast_showcase_pieces');
      expect(sent.text).toMatch(/^Namaste Priya, here are a few pieces we thought you would like to see\./);
      expect(sent.text).toMatch(/\nSee the pieces: http:\/\/localhost:3000\/showcase#t=[\w-]{43}$/);
      expect(JSON.stringify(h.fake.delivered)).not.toMatch(/price|rupee|₹|\bRs\b|\binr\b/i);
      // The stored message holds the showcase code, never the link.
      const stored = await outboundOf(h.pool, h.shop);
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ source_kind: 'catalogue', source_id: d.id, idempotency_key: `showcase:${d.id}:CU-002`, status: 'sent' });
      expect(JSON.stringify(stored)).not.toMatch(/#t=|showcase#/);
      expect(JSON.stringify(stored)).toContain(d.id);
      // The showcase now names the customer and is sent; the link is held as a hash only.
      const read = await h.asStaff('readShowcaseDraft', { showcaseId: d.id });
      expect(read.body).toMatchObject({ status: 'sent', audience: null, customer: { id: 'CU-002', name: 'Priya Malhotra' } });
      const row = await h.pool.query(`select customer_id, audience_group, sent_at, public_link_token_hash, link_seq from showcases where shop_id = $1`, [h.shop.shopId]);
      expect(row.rows).toEqual([
        { customer_id: id, audience_group: null, sent_at: h.clock.now(), public_link_token_hash: expect.stringMatching(/^[0-9a-f]{64}$/), link_seq: 1 },
      ]);
    }));
  it('S13 audit: showcase_sent holds the customer code, one recipient and the piece tags, with no phone, name, text or token', () =>
    withShop(async (h) => {
      const { code } = await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
      await ledgerForOptedIn(h);
      const tags = await fourPieces(h);
      const d = await draftOf(h, tags);
      await sendTo(h, d, { kind: 'one', customerId: code });
      await runBroadcastJobs(h);
      const entries = await auditOf(h, 'showcase_sent');
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        actor_name: 'Rajesh Verma',
        entity_type: 'showcase',
        entity_id: d.id,
        before_value: null,
        after_value: { customerId: 'CU-002', recipientCount: 1, pieceIds: tags },
      });
      const phone = (await h.pool.query<{ phone: string }>(`select phone from customers where shop_id = $1 and code = 'CU-002'`, [h.shop.shopId])).rows[0].phone;
      const blob = JSON.stringify(entries);
      expect(blob).not.toContain(phone);
      expect(blob).not.toMatch(/\+91|#t=|showcase#|Namaste|Priya|[\w-]{43}/);
      // A send to one person writes no broadcast_sent entry.
      expect(await broadcastAudit(h, 'broadcast_sent')).toEqual([]);
    }));
  it('AC2: a customer who is not opted in is refused with the sentence, nothing is sent and nothing is written', () =>
    withShop(async (h) => {
      await addNamed(h, 'Sunita Rao', 'Regular', false, 'CU-004');
      const d = await draftOf(h, await fourPieces(h));
      const before = await writeCounts(h);
      const res = await sendTo(h, d, { kind: 'one', customerId: 'CU-004' });
      expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: 'Sunita Rao is not opted in to WhatsApp, so nothing was sent.' } });
      expect(BROADCAST_MESSAGES.notOptedIn('Sunita Rao')).toBe(res.body.message);
      expect(await runBroadcastJobs(h)).toBe(0);
      expect(h.fake.calls).toEqual([]);
      expect(await writeCounts(h)).toEqual(before);
      expect((await h.asStaff('readShowcaseDraft', { showcaseId: d.id })).body).toMatchObject({ status: 'draft', customer: null });
    }));
  it('a customer whose consent copy says opted in but whose ledger says opted out is refused too', () =>
    withShop(async (h) => {
      const { code, id } = await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
      await ledgerForOptedIn(h);
      await optOut(h, id);
      await h.pool.query('update customers set opted_in = true where shop_id = $1 and id = $2', [h.shop.shopId, id]);
      const d = await draftOf(h, await fourPieces(h));
      const res = await sendTo(h, d, { kind: 'one', customerId: code });
      expect(res).toMatchObject({ status: 422, body: { message: 'Priya Malhotra is not opted in to WhatsApp, so nothing was sent.' } });
      expect(h.fake.calls).toEqual([]);
    }));
  it('an unknown or erased customer is not found', () =>
    withShop(async (h) => {
      await addNamed(h, 'Meera Rao', 'Regular', true, 'CU-005');
      await h.pool.query(`update customers set status = 'erased' where shop_id = $1 and code = 'CU-005'`, [h.shop.shopId]);
      const d = await draftOf(h, await fourPieces(h));
      for (const customerId of ['CU-005', 'CU-999']) {
        expect((await sendTo(h, d, { kind: 'one', customerId })).status).toBe(404);
      }
    }));
  it('AC4: a piece sold since it was picked is refused and named, for one person and for an audience; nothing is written', () =>
    withShop(async (h) => {
      await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
      await ledgerForOptedIn(h);
      const tags = await fourPieces(h);
      const d = await draftOf(h, tags);
      await h.pool.query(`update pieces set status = 'billed' where shop_id = $1 and tag_no = 'TAG-7521'`, [h.shop.shopId]);
      const before = await writeCounts(h);
      for (const to of [{ kind: 'one', customerId: 'CU-002' }, { kind: 'audience', audience: 'VIP Bridal' }]) {
        const res = await sendTo(h, d, to);
        expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: 'TAG-7521 is not in stock, so it cannot be shown.' } });
      }
      expect(await writeCounts(h)).toEqual(before);
      expect(h.fake.calls).toEqual([]);
    }));
  it('a template that is not approved is refused with its name and nothing is written', () =>
    withShop(
      async (h) => {
        await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
        await ledgerForOptedIn(h);
        const d = await draftOf(h, await fourPieces(h));
        const before = await writeCounts(h);
        const res = await sendTo(h, d, { kind: 'one', customerId: 'CU-002' });
        expect(res.status).toBe(422);
        expect(res.body.message).toContain('broadcast_showcase_pieces');
        expect(await writeCounts(h)).toEqual(before);
      },
      { approved: false },
    ));
  it('a showcase with no pieces, a showcase already sent and an older version are refused', () =>
    withShop(async (h) => {
      await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
      await ledgerForOptedIn(h);
      const empty = await draftOf(h, []);
      expect(await sendTo(h, empty, { kind: 'one', customerId: 'CU-002' })).toEqual({
        status: 422,
        body: { code: 'rule_refused', message: BROADCAST_MESSAGES.showcaseNoPieces },
      });
      const d = await draftOf(h, await fourPieces(h));
      const stale = await sendTo(h, { ...d, version: d.version + 5 }, { kind: 'one', customerId: 'CU-002' });
      expect(stale.status).toBe(409);
      expect((await sendTo(h, d, { kind: 'one', customerId: 'CU-002' })).status).toBe(200);
      const again = await sendTo(h, d, { kind: 'one', customerId: 'CU-002' }, 'another-key');
      expect(again).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.showcaseAlreadySent } });
      const update = await h.asStaff('updateShowcaseDraft', { showcaseId: d.id, version: d.version, pieceIds: [] });
      expect(update).toMatchObject({ status: 422, body: { message: BROADCAST_MESSAGES.showcaseAlreadySent } });
      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(1);
    }));
  it('a repeat with the same Idempotency-Key answers the same and sends one message', () =>
    withShop(async (h) => {
      await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
      await ledgerForOptedIn(h);
      const d = await draftOf(h, await fourPieces(h));
      const first = await sendTo(h, d, { kind: 'one', customerId: 'CU-002' }, 'same-key');
      const second = await sendTo(h, d, { kind: 'one', customerId: 'CU-002' }, 'same-key');
      expect(second).toEqual(first);
      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(1);
      expect(await auditOf(h, 'showcase_sent')).toHaveLength(1);
    }));
  it('a customer who opts out after Send is not messaged (consent is read again at send)', () =>
    withShop(async (h) => {
      const { code, id } = await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
      await ledgerForOptedIn(h);
      const d = await draftOf(h, await fourPieces(h));
      expect((await sendTo(h, d, { kind: 'one', customerId: code })).status).toBe(200);
      await optOut(h, id);
      await runBroadcastJobs(h);
      expect(h.fake.calls).toEqual([]);
    }));
  it('quiet hours: from 21:00 the send is refused with the broadcast sentence; before 09:00 it is held to 09:00', async () => {
    await withShop(
      async (h) => {
        await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
        await ledgerForOptedIn(h);
        const d = await draftOf(h, await fourPieces(h));
        const before = await writeCounts(h);
        for (const to of [{ kind: 'one', customerId: 'CU-002' }, { kind: 'audience', audience: 'All' }]) {
          const res = await sendTo(h, d, to);
          expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.quietHours } });
        }
        expect(await writeCounts(h)).toEqual(before);
      },
      { start: NIGHT },
    );
    await withShop(
      async (h) => {
        await addNamed(h, 'Priya Malhotra', 'VIP Bridal', true, 'CU-002');
        await ledgerForOptedIn(h);
        const d = await draftOf(h, await fourPieces(h));
        expect((await sendTo(h, d, { kind: 'one', customerId: 'CU-002' })).status).toBe(200);
        expect(await runBroadcastJobs(h)).toBe(0);
        expect(h.fake.calls).toEqual([]);
        // 09:00 in the shop is 03:30 UTC.
        h.clock.set(new Date('2026-03-14T03:30:00.000Z'));
        expect(await runBroadcastJobs(h)).toBe(1);
        expect(h.fake.delivered).toHaveLength(1);
      },
      { start: EARLY },
    );
  });
});
describeDb('Send a showcase to a broadcast audience (EP-34-S13)', () => {
  it('AC3: an audience send goes through startBroadcast: 86 opted-in customers get a message, 4 not opted in get none, and both audit entries are written', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 86, notOptedIn: 4 });
      await addGroup(h, 'Regular', { optedIn: 5, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const tags = await fourPieces(h);
      const d = await draftOf(h, tags);
      const res = await sendTo(h, d, { kind: 'audience', audience: 'VIP Bridal' });
      expect(res).toEqual({ status: 200, body: { ok: true, id: d.id } });
      expect(h.fake.calls).toEqual([]);
      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(86);
      expect(new Set(h.fake.delivered.map((x) => x.templateName))).toEqual(new Set(['broadcast_showcase_pieces']));
      for (const x of h.fake.delivered) expect(x.text).toMatch(/\nSee the pieces: http:\/\/localhost:3000\/showcase#t=[\w-]{43}$/);
      // One broadcast over the showcase's pieces, linked to this showcase; no second showcase is made.
      const broadcast = await h.pool.query(
        `select b.code, b.audience, b.status, b.recipient_count, b.skipped_count, s.code as showcase_code
           from broadcasts b join showcases s on s.shop_id = b.shop_id and s.id = b.showcase_id where b.shop_id = $1`,
        [h.shop.shopId],
      );
      expect(broadcast.rows).toEqual([
        { code: 'BC-2026-0001', audience: 'VIP Bridal', status: 'sent', recipient_count: 86, skipped_count: 4, showcase_code: d.id },
      ]);
      const showcases = await h.pool.query(`select code, audience_group, customer_id, sent_at from showcases where shop_id = $1`, [h.shop.shopId]);
      expect(showcases.rows).toEqual([{ code: d.id, audience_group: 'VIP Bridal', customer_id: null, sent_at: h.clock.now() }]);
      const pieces = await h.pool.query(`select count(*)::int as n from broadcast_pieces where shop_id = $1`, [h.shop.shopId]);
      expect(pieces.rows[0].n).toBe(4);
      const stored = await outboundOf(h.pool, h.shop);
      expect(stored).toHaveLength(86);
      expect(stored[0]).toMatchObject({ source_kind: 'broadcast', source_id: 'BC-2026-0001' });
      expect(JSON.stringify(stored)).not.toMatch(/#t=|showcase#/);
      // Both entries: broadcast_sent from startBroadcast and showcase_sent, neither with a phone or token.
      expect(await broadcastAudit(h, 'broadcast_sent')).toHaveLength(1);
      const entries = await auditOf(h, 'showcase_sent');
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        entity_id: d.id,
        after_value: { audience: 'VIP Bridal', recipientCount: 86, pieceIds: tags },
      });
      expect(JSON.stringify(entries)).not.toMatch(/\+91|#t=|showcase#|Namaste|[\w-]{43}/);
      const read = await h.asStaff('readShowcaseDraft', { showcaseId: d.id });
      expect(read.body).toMatchObject({ status: 'sent', audience: 'VIP Bridal', customer: null });
    }));
  it('an audience with nobody opted in is refused and nothing is written', () =>
    withShop(async (h) => {
      await addGroup(h, 'Wholesale', { optedIn: 0, notOptedIn: 3 });
      const d = await draftOf(h, await fourPieces(h));
      const before = await writeCounts(h);
      const res = await sendTo(h, d, { kind: 'audience', audience: 'Wholesale' });
      expect(res).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.nobodyOptedIn } });
      expect(await writeCounts(h)).toEqual(before);
      expect((await h.asStaff('readShowcaseDraft', { showcaseId: d.id })).body.status).toBe('draft');
    }));
  it('an input that is neither one person nor an audience is a validation refusal', () =>
    withShop(async (h) => {
      const d = await draftOf(h, await fourPieces(h));
      for (const to of [{ kind: 'nobody' }, { kind: 'audience', audience: 'Festive collector' }, { kind: 'one' }]) {
        const res = await sendTo(h, d, to);
        expect(res.status, JSON.stringify(to)).toBe(400);
        expect(res.body.code).toBe('validation');
      }
    }));
});
