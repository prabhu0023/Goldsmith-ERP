/**
 * Create Scrap request (EP-27-S2, S3, S4, S11 request): the real requestScrap operation through the
 * production app. TAG-7701 is Temple Haram, gross 84.5000 g, stones 6.1000 g, net 78.4000 g.
 */
import { EDIT_MESSAGES, SCRAP_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import { SALE, type StockOutHarness, stockOutRows } from '../stock/stock-out-test-helpers.js';
import { outboxOf, pieceRow, refused, stateAuditOf, transitionsOf } from '../stock/stock-test-helpers.js';
import {
  addScrapPiece,
  auditOfKind,
  NET_UNITS,
  outboxCount,
  requestScrapOn,
  scrapRows,
  seedScrapRequest,
  startScrapHarness,
} from './scrap-test-helpers.js';

const REASON = '108 days unsold. Melt and remake in a lighter style.';
const sayWhy = refused(SCRAP_MESSAGES.sayWhy);
const notInStock = (tag: string) => refused(SCRAP_MESSAGES.notInStock(tag));

describeDb('requestScrap (EP-27-S2, S3, S4, S11)', () => {
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startScrapHarness();
    // An earlier, decided request holds SR-101, so the first new one is SR-102.
    await addScrapPiece(h, 'TAG-7700');
    await h.pool.query(`update pieces set status = 'scrapped' where shop_id = $1 and tag_no = 'TAG-7700'`, [h.shop.shopId]);
    await seedScrapRequest(h, {
      code: 'SR-101',
      tagNo: 'TAG-7700',
      status: 'declined',
      decidedById: h.ownerId,
      decidedByName: 'Sanjay Seth',
      decidedAt: new Date(SERVER_NOW.getTime() - 60 * 60 * 1000),
    });
    await addScrapPiece(h, 'TAG-7701');
  });
  afterAll(async () => {
    await h?.close();
  });
  beforeEach(() => {
    h.logged.length = 0;
  });

  it('S2 AC2, S4 AC1: Rajesh asks to scrap TAG-7701; SR-102 is pending and the piece is with the owner, one version up, one transition', async () => {
    const before = await pieceRow(h, 'TAG-7701');
    const res = await requestScrapOn(h, 'TAG-7701', REASON);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'SR-102' } });
    expect(await scrapRows(h, 'TAG-7701')).toEqual([
      expect.objectContaining({
        code: 'SR-102',
        status: 'pending',
        reason: REASON,
        requested_by_id: h.userId,
        requested_by_name: 'Rajesh Verma',
        requested_at: SERVER_NOW,
        decided_by_id: null,
        decided_by_name: null,
        decided_at: null,
        pool_entry_code: null,
      }),
    ]);
    const after = await pieceRow(h, 'TAG-7701');
    expect(after).toMatchObject({ status: 'with_owner', prev_status: null, version: before.version + 1 });
    expect(after.in_stock_at).toEqual(before.in_stock_at);
    expect(await transitionsOf(h, 'TAG-7701')).toEqual([
      expect.objectContaining({ from_status: 'in_stock', to_status: 'with_owner', prev_status: null, operation: 'scrap_requested', reason: REASON, actor_name: 'Rajesh Verma', at: SERVER_NOW }),
    ]);
    expect(await stateAuditOf(h, 'TAG-7701')).toHaveLength(1);
  });

  it('S4 AC2, AC3: a sale and an edit proposal on the parked piece are refused', async () => {
    const sale = await h.call('stockOut', { tagNos: ['TAG-7701'], ...SALE }, { session: h.session });
    expect(sale).toEqual(notInStock('TAG-7701'));
    const edit = await h.call('proposeEdit', { tagNo: 'TAG-7701', field: 'name', to: 'Temple Haram long', reason: 'Typo on the tag.' }, { session: h.session });
    expect(edit).toEqual(refused(EDIT_MESSAGES.notInStock('TAG-7701')));
    expect((await pieceRow(h, 'TAG-7701')).status).toBe('with_owner');
    expect((await stockOutRows(h)).filter((r) => r.tags.includes('TAG-7701'))).toEqual([]);
  });

  it('S3 AC2: Deepak asks about the same piece; refused, and SR-102 is unchanged', async () => {
    const rows = await scrapRows(h);
    const version = (await pieceRow(h, 'TAG-7701')).version;
    expect(await requestScrapOn(h, 'TAG-7701', 'Another reason', h.deepak.session)).toEqual(notInStock('TAG-7701'));
    expect(await scrapRows(h)).toEqual(rows);
    expect((await pieceRow(h, 'TAG-7701')).version).toBe(version);
  });

  it('S4 AC5: the parked piece leaves "Can sell" and the floor total falls by 78.4000 g', async () => {
    await addScrapPiece(h, 'TAG-7710');
    const totals = async () => (await h.call('readStockTotals', {}, { session: h.session })).body as { inStockCount: number; pureGoldG: string };
    const listed = async () =>
      ((await h.call('listPieces', { filter: 'can_sell', pageSize: 200 }, { session: h.session })).body.items as { tagNo: string }[]).map((p) => p.tagNo);
    const before = await totals();
    expect(await listed()).toContain('TAG-7710');
    expect((await requestScrapOn(h, 'TAG-7710', REASON)).status).toBe(200);
    const after = await totals();
    expect(after.inStockCount).toBe(before.inStockCount - 1);
    expect((Number(before.pureGoldG) - Number(after.pureGoldG)).toFixed(4)).toBe('78.4000');
    expect(await listed()).not.toContain('TAG-7710');
  });

  it('S2 AC4: the reason is stored trimmed', async () => {
    await addScrapPiece(h, 'TAG-7720');
    expect((await requestScrapOn(h, 'tag-7720', ' 108 days unsold ')).status).toBe(200);
    expect((await scrapRows(h, 'TAG-7720'))[0].reason).toBe('108 days unsold');
  });

  it('S2 AC3: "ok" and spaces are refused with the sentence; nothing is stored and the piece is unchanged', async () => {
    await addScrapPiece(h, 'TAG-7730');
    const before = await pieceRow(h, 'TAG-7730');
    const rows = (await scrapRows(h)).length;
    const events = await outboxCount(h);
    for (const reason of ['ok', '   ', '', ' ab ']) expect(await requestScrapOn(h, 'TAG-7730', reason), JSON.stringify(reason)).toEqual(sayWhy);
    expect(await pieceRow(h, 'TAG-7730')).toEqual(before);
    expect((await scrapRows(h)).length).toBe(rows);
    expect(await transitionsOf(h, 'TAG-7730')).toEqual([]);
    expect(await outboxCount(h)).toBe(events);
    expect((await requestScrapOn(h, 'TAG-7730', 'abc')).status).toBe(200);
  });

  it('S3 AC1, AC3: a billed, stopped, draft or scrapped piece is "not in stock", even with a bad reason (piece checked first)', async () => {
    for (const [tag, status] of [
      ['TAG-7914', 'billed'],
      ['TAG-7915', 'stopped'],
      ['TAG-7916', 'draft'],
      ['TAG-7917', 'scrapped'],
    ] as const) {
      await addScrapPiece(h, tag, status);
      const before = await pieceRow(h, tag);
      expect(await requestScrapOn(h, tag, REASON), tag).toEqual(notInStock(tag));
      expect(await requestScrapOn(h, tag, 'x'), tag).toEqual(notInStock(tag));
      expect(await pieceRow(h, tag)).toEqual(before);
      expect(await scrapRows(h, tag)).toEqual([]);
    }
  });

  it('answers not_found for an unknown tag', async () => {
    const res = await requestScrapOn(h, 'TAG-0000', REASON);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('not_found');
  });

  it('S2 AC5: the owner may ask, and is the requester; a karigar is forbidden', async () => {
    await addScrapPiece(h, 'TAG-7740');
    await addScrapPiece(h, 'TAG-7741');
    const res = await requestScrapOn(h, 'TAG-7740', REASON, h.owner);
    expect(res.status).toBe(200);
    expect((await scrapRows(h, 'TAG-7740'))[0]).toMatchObject({ requested_by_id: h.ownerId, requested_by_name: 'Sanjay Seth' });
    const denied = await requestScrapOn(h, 'TAG-7741', REASON, h.karigar.session);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('forbidden');
    expect((await pieceRow(h, 'TAG-7741')).status).toBe('in_stock');
    expect(await scrapRows(h, 'TAG-7741')).toEqual([]);
  });

  it('S2 AC5: the same Idempotency-Key twice gives the first id and one request', async () => {
    await addScrapPiece(h, 'TAG-7750');
    const first = await requestScrapOn(h, 'TAG-7750', REASON, h.session, 'scrap-key-7750');
    const again = await requestScrapOn(h, 'TAG-7750', REASON, h.session, 'scrap-key-7750');
    expect(first.status).toBe(200);
    expect(again).toEqual(first);
    expect(await scrapRows(h, 'TAG-7750')).toHaveLength(1);
    expect(await transitionsOf(h, 'TAG-7750')).toHaveLength(1);
  });

  it('S4 AC4: a failed insert rolls back the piece move, the request, the transition, the audit entries and the outbox', async () => {
    await addScrapPiece(h, 'TAG-7760');
    const before = await pieceRow(h, 'TAG-7760');
    const events = await outboxCount(h);
    const audits = Number((await h.pool.query('select count(*) from audit_entries where shop_id = $1', [h.shop.shopId])).rows[0].count);
    // A test-only trigger that fails the insert of this one reason, so other test files are not affected.
    await h.pool.query(`
      create or replace function scrap_requests_test_fail() returns trigger language plpgsql as $$
      begin
        if new.reason = 'FORCE-INSERT-FAILURE' then raise exception 'forced scrap request failure'; end if;
        return new;
      end $$`);
    await h.pool.query('create trigger scrap_requests_test_fail before insert on scrap_requests for each row execute function scrap_requests_test_fail()');
    try {
      const res = await requestScrapOn(h, 'TAG-7760', 'FORCE-INSERT-FAILURE');
      expect(res.status).toBe(500);
    } finally {
      await h.pool.query('drop trigger if exists scrap_requests_test_fail on scrap_requests');
      await h.pool.query('drop function if exists scrap_requests_test_fail()');
      h.logged.length = 0;
    }
    expect(await pieceRow(h, 'TAG-7760')).toEqual(before);
    expect(await scrapRows(h, 'TAG-7760')).toEqual([]);
    expect(await transitionsOf(h, 'TAG-7760')).toEqual([]);
    expect(await outboxCount(h)).toBe(events);
    expect(Number((await h.pool.query('select count(*) from audit_entries where shop_id = $1', [h.shop.shopId])).rows[0].count)).toBe(audits);
    expect((await requestScrapOn(h, 'TAG-7760', REASON)).status).toBe(200);
  });

  it('S11 AC1: one scrap_requested entry: Rajesh, staff, the SR code, TAG-7701, the reason and netG 784000; and one scrap.requested event is queued', async () => {
    const entries = (await auditOfKind(h, 'scrap_requested')).filter((e) => e.entity_id === 'SR-102');
    expect(entries).toEqual([
      expect.objectContaining({
        actor_id: h.userId,
        actor_name: 'Rajesh Verma',
        actor_role: 'staff',
        entity_type: 'scrap_request',
        entity_id: 'SR-102',
        reference: 'TAG-7701',
        reason: REASON,
        summary: 'Scrap requested for TAG-7701',
        after_value: { status: 'pending', netG: NET_UNITS },
      }),
    ]);
    // EP-27-S10: the request queues "Scrap requested" for staff and the owner (the piece, its new version, the request id); no sale or scrap event exists.
    expect(await outboxOf(h, 'scrap.requested', 'TAG-7701')).toEqual([
      expect.objectContaining({ entity_type: 'piece', entity_version: (await pieceRow(h, 'TAG-7701')).version, payload: { requestId: 'SR-102' }, audience: { channels: ['role:staff', 'role:owner'] } }),
    ]);
    expect(await outboxOf(h, 'piece.scrapped', 'TAG-7701')).toEqual([]);
    expect(await outboxOf(h, 'piece.billed', 'TAG-7701')).toEqual([]);
  });

  it('S3 AC4: a sale and a request racing on one piece give exactly one winner, in 10 rounds', async () => {
    for (let round = 0; round < 10; round++) {
      const tag = `TAG-78${String(round).padStart(2, '0')}`;
      await addScrapPiece(h, tag);
      const results = await releaseTogether([
        () => h.call('stockOut', { tagNos: [tag], ...SALE }, { session: h.deepak.session }),
        () => requestScrapOn(h, tag, REASON),
      ]);
      const { winner, losers } = expectExactlyOne(results);
      expect(losers, tag).toEqual([notInStock(tag)]);
      const piece = await pieceRow(h, tag);
      const requests = await scrapRows(h, tag);
      if (winner.body.id?.toString().startsWith('SR-')) {
        expect(piece.status).toBe('with_owner');
        expect(requests).toHaveLength(1);
      } else {
        expect(piece.status).toBe('billed');
        expect(requests).toEqual([]);
      }
      expect(await transitionsOf(h, tag)).toHaveLength(1);
    }
    expect(h.logged).toEqual([]);
  });
});
