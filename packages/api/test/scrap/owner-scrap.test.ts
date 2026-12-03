/**
 * Owner scrap (EP-27-S6, S8, S9 AC4): the real ownerScrap operation through the production app.
 * The owner marks a parked piece as scrap and its net gold goes back in the pool in one
 * transaction. TAG-7701 is Temple Haram: gross 845000, stones 61000, net 784000 units; the pool
 * holds 8125800 units. Every figure is an integer of 0.0001 g.
 */
import { DomainError, EDIT_MESSAGES, PIECE_MESSAGES, POOL_MESSAGES, SCRAP_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { updatePieceState } from '../../src/stock/update-piece-state.js';
import { checkPoolConsistency } from '../../src/pool/pool-consistency.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addEditPiece, agreed, apply, editRow, pieceFacts, proposed, startEditsHarness, type EditsHarness } from '../edits/edits-test-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { inTransaction } from '../pool/pool-test-helpers.js';
import type { StockOutHarness } from '../stock/stock-out-test-helpers.js';
import { outboxOf, pieceRow, refused, transitionsOf } from '../stock/stock-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import {
  addScrapPiece,
  auditOfKind,
  NET_UNITS,
  outboxCount,
  ownerCtx,
  ownerScrapOn,
  parkedWithRequest,
  POOL_UNITS,
  poolEntryCodes,
  poolUnits,
  recoveredEntries,
  requestScrapOn,
  scrapRows,
  seedScrapRequest,
  startScrapHarness,
} from './scrap-test-helpers.js';
const alreadyDecided = refused(SCRAP_MESSAGES.alreadyDecided);
const REASON = '108 days unsold. Melt and remake in a lighter style.';
describeDb('ownerScrap (EP-27-S6, S9 AC4)', () => {
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startScrapHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const consistent = async () => expect(await checkPoolConsistency(h.pool, h.shop)).toMatchObject({ ok: true });
  it('S6 AC1: the owner marks SR-101 scrapped; the piece, the request and the pool agree and the ledger has one recovered entry', async () => {
    await parkedWithRequest(h, 'SR-101', 'TAG-7701');
    const before = await pieceRow(h, 'TAG-7701');
    expect(await poolUnits(h)).toBe(POOL_UNITS);
    expect(await ownerScrapOn(h, 'SR-101')).toEqual({ status: 200, body: { ok: true } });
    const piece = await pieceRow(h, 'TAG-7701');
    expect(piece).toMatchObject({ status: 'scrapped', prev_status: null, version: before.version + 1 });
    expect(await transitionsOf(h, 'TAG-7701')).toEqual([
      expect.objectContaining({ from_status: 'with_owner', to_status: 'scrapped', operation: 'scrap_marked', actor_name: 'Sanjay Seth', reason: REASON }),
    ]);
    const entries = await recoveredEntries(h);
    expect(entries).toEqual([
      { code: expect.stringMatching(/^PL-\d{3}$/), delta_units: NET_UNITS, note: 'Scrap: TAG-7701', ref_type: 'piece', ref_id: 'TAG-7701' },
    ]);
    expect(await poolUnits(h)).toBe(8_909_800);
    expect(8_909_800 - POOL_UNITS).toBe(NET_UNITS);
    expect(await scrapRows(h, 'TAG-7701')).toEqual([
      expect.objectContaining({
        code: 'SR-101',
        status: 'scrapped',
        decided_by_id: h.ownerId,
        decided_by_name: 'Sanjay Seth',
        decided_at: SERVER_NOW,
        pool_entry_code: entries[0].code,
      }),
    ]);
    expect(await checkPoolConsistency(h.pool, h.shop)).toEqual({ balanceUnits: 8_909_800, ledgerUnits: 8_909_800, ok: true });
    expect(await outboxOf(h, 'piece.scrapped', 'TAG-7701')).toHaveLength(1);
    expect(await outboxOf(h, 'metal_pool.changed')).toHaveLength(1);
  });
  it('S6 AC3: a second scrap of SR-101 is refused as decided and posts no second entry; a decline after the scrap is refused too', async () => {
    const entries = await poolEntryCodes(h);
    const scrapRowsBefore = await scrapRows(h, 'TAG-7701');
    expect(await ownerScrapOn(h, 'SR-101')).toEqual(alreadyDecided);
    expect(await h.call('ownerDeclineScrap', { requestId: 'SR-101' }, { session: h.owner })).toEqual(alreadyDecided);
    expect(await poolEntryCodes(h)).toEqual(entries);
    expect(await recoveredEntries(h)).toHaveLength(1);
    expect(await poolUnits(h)).toBe(8_909_800);
    expect(await scrapRows(h, 'TAG-7701')).toEqual(scrapRowsBefore);
    expect((await pieceRow(h, 'TAG-7701')).status).toBe('scrapped');
    await consistent();
  });
  it('S6 AC5: a scrapped piece refuses every state move and weight write, the owner included, and every call writes nothing', async () => {
    const version = (await pieceRow(h, 'TAG-7701')).version;
    for (const to of ['draft', 'with_owner', 'stopped', 'in_stock', 'billed', 'scrapped'] as const) {
      await expect(
        inTransaction(h.pool, (tx) => updatePieceState(tx, ownerCtx(h), { tagNos: ['TAG-7701'], to, operation: 'test_move' })),
        `to ${to}`,
      ).rejects.toThrow(new DomainError('TAG-7701 is scrapped.'));
    }
    expect(PIECE_MESSAGES.scrapped('TAG-7701')).toBe('TAG-7701 is scrapped.');
    expect(await requestScrapOn(h, 'TAG-7701', REASON, h.owner)).toEqual(refused('TAG-7701 is not in stock.'));
    expect((await h.call('stockOut', { tagNos: ['TAG-7701'], reference: 'REF-1', invoiceNo: 'INV-1' }, { session: h.owner })).status).toBe(422);
    expect((await pieceRow(h, 'TAG-7701')).version).toBe(version);
    expect(await transitionsOf(h, 'TAG-7701')).toHaveLength(1);
  });
  it('S6 AC2: staff and a karigar are refused with the owner sentence; piece, request and pool stay as they were', async () => {
    await parkedWithRequest(h, 'SR-102', 'TAG-7702');
    const pool = await poolUnits(h);
    const outbox = await outboxCount(h);
    for (const session of [h.session, h.deepak.session]) {
      expect(await ownerScrapOn(h, 'SR-102', session)).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'Only the owner can mark a piece as scrap.' },
      });
    }
    expect((await ownerScrapOn(h, 'SR-102', h.karigar.session)).status).toBe(403);
    expect((await pieceRow(h, 'TAG-7702')).status).toBe('with_owner');
    expect((await scrapRows(h, 'TAG-7702'))[0]).toMatchObject({ status: 'pending', decided_by_id: null, decided_at: null, pool_entry_code: null });
    expect(await poolUnits(h)).toBe(pool);
    expect(await outboxCount(h)).toBe(outbox);
    await consistent();
  });
  it('an unknown request is not found and a blank id is a validation refusal', async () => {
    expect(await ownerScrapOn(h, 'SR-999')).toEqual({ status: 404, body: { code: 'not_found', message: 'Scrap request SR-999 was not found.' } });
    const blank = await ownerScrapOn(h, '   ');
    expect(blank.status).toBe(400);
    expect(blank.body).toMatchObject({ code: 'validation', field: 'requestId' });
  });
  it('S6 AC4: a piece with no gold weight is refused, nothing changes and nothing is published', async () => {
    await addScrapPiece(h, 'TAG-ZERO', 'with_owner');
    await h.pool.query(`update pieces set stone_units = gross_units where shop_id = $1 and tag_no = 'TAG-ZERO'`, [h.shop.shopId]);
    await seedScrapRequest(h, { code: 'SR-110', tagNo: 'TAG-ZERO' });
    const before = { pool: await poolUnits(h), outbox: await outboxCount(h), codes: await poolEntryCodes(h), piece: await pieceRow(h, 'TAG-ZERO') };
    const scrapAudits = (await auditOfKind(h, 'scrap_marked')).length;
    expect(await ownerScrapOn(h, 'SR-110')).toEqual(refused('TAG-ZERO has no gold weight to put back in the pool.'));
    expect(await pieceRow(h, 'TAG-ZERO')).toEqual(before.piece);
    expect(await transitionsOf(h, 'TAG-ZERO')).toEqual([]);
    expect((await scrapRows(h, 'TAG-ZERO'))[0]).toMatchObject({ status: 'pending', decided_at: null, pool_entry_code: null });
    expect(await poolUnits(h)).toBe(before.pool);
    expect(await poolEntryCodes(h)).toEqual(before.codes);
    expect(await outboxCount(h)).toBe(before.outbox);
    expect(await outboxOf(h, 'piece.scrapped', 'TAG-ZERO')).toEqual([]);
    expect((await auditOfKind(h, 'scrap_marked')).length).toBe(scrapAudits);
    await consistent();
  });
  it('S6 AC4: a piece whose gold is already back in the pool is refused with the pool sentence and rolls back', async () => {
    await parkedWithRequest(h, 'SR-111', 'TAG-7711');
    await addLedgerEntry(h.pool, h.shop, { kind: 'recovered', code: 'PL-900', deltaUnits: 5_000, refType: 'piece', refId: 'TAG-7711', note: 'Scrap: TAG-7711' });
    const before = { pool: await poolUnits(h), outbox: await outboxCount(h), codes: await poolEntryCodes(h) };
    expect(await ownerScrapOn(h, 'SR-111')).toEqual(refused(POOL_MESSAGES.alreadyRecovered));
    expect((await pieceRow(h, 'TAG-7711')).status).toBe('with_owner');
    expect((await scrapRows(h, 'TAG-7711'))[0].status).toBe('pending');
    expect(await poolUnits(h)).toBe(before.pool);
    expect(await poolEntryCodes(h)).toEqual(before.codes);
    expect(await outboxCount(h)).toBe(before.outbox);
    expect(await outboxOf(h, 'piece.scrapped', 'TAG-7711')).toEqual([]);
    expect(await transitionsOf(h, 'TAG-7711')).toEqual([]);
  });
  it('a stopped parked piece refuses the decision with the stopped sentence and the request stays pending', async () => {
    await parkedWithRequest(h, 'SR-112', 'TAG-7712');
    await h.pool.query(`update pieces set status = 'stopped', prev_status = 'with_owner' where shop_id = $1 and tag_no = 'TAG-7712'`, [h.shop.shopId]);
    const before = { pool: await poolUnits(h), outbox: await outboxCount(h) };
    expect(await ownerScrapOn(h, 'SR-112')).toEqual(refused(PIECE_MESSAGES.stopped));
    expect((await pieceRow(h, 'TAG-7712')).status).toBe('stopped');
    expect((await scrapRows(h, 'TAG-7712'))[0].status).toBe('pending');
    expect(await poolUnits(h)).toBe(before.pool);
    expect(await outboxCount(h)).toBe(before.outbox);
  });
  it('S9 AC4: the owner scraps a request he created himself; the same rules apply', async () => {
    await addScrapPiece(h, 'TAG-7713');
    const made = await requestScrapOn(h, 'TAG-7713', REASON, h.owner);
    expect(made.status).toBe(200);
    const code = made.body.id as string;
    const pool = await poolUnits(h);
    expect(await ownerScrapOn(h, code)).toEqual({ status: 200, body: { ok: true } });
    expect(await scrapRows(h, 'TAG-7713')).toEqual([
      expect.objectContaining({ code, status: 'scrapped', requested_by_id: h.ownerId, decided_by_id: h.ownerId, decided_by_name: 'Sanjay Seth' }),
    ]);
    expect(await poolUnits(h)).toBe(pool + NET_UNITS);
    expect((await pieceRow(h, 'TAG-7713')).status).toBe('scrapped');
    await consistent();
  });
});
describeDb('ownerScrap and the open edits of the piece (EP-27-S8)', () => {
  let h: EditsHarness;
  let seq = 0;
  const nextSeq = () => {
    seq += 1;
    return seq;
  };
  beforeAll(async () => {
    h = await startEditsHarness();
    await addLedgerEntry(h.pool, h.shop, { kind: 'opening', deltaUnits: POOL_UNITS, note: 'Opening balance' });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** A piece in stock with an open proposal (and an agreed token when `tokenSent`), parked by Rajesh's request; returns the codes. */
  async function parked(tagNo: string, options: { tokenSent?: boolean } = {}) {
    await addEditPiece(h, tagNo, { grossUnits: 845_000, stoneUnits: 61_000 });
    const edit = await proposed(h, h.rajesh, { tagNo, field: 'name', to: `Kundan Choker ${nextSeq()}` });
    const digits = options.tokenSent ? await agreed(h, edit) : null;
    const made = await requestScrapOn(h, tagNo, REASON, h.rajesh.session);
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    return { edit, digits, request: made.body.id as string };
  }
  const scrap = (request: string, session = h.owner.session) => h.call('ownerScrap', { requestId: request }, { session });
  const voided = async (edit: string) =>
    (await h.pool.query(`select 1 from audit_entries where shop_id = $1 and kind = 'edit_voided' and entity_id = $2`, [h.shop.shopId, edit])).rowCount;
  it('S8 AC1: a proposed edit becomes void (scrapped) in the scrap transaction, with an edit_voided entry', async () => {
    const { edit, request } = await parked('TAG-8841');
    expect((await editRow(h, edit)).status).toBe('proposed');
    expect((await scrap(request)).status).toBe(200);
    expect(await editRow(h, edit)).toMatchObject({ status: 'void', void_reason: 'scrapped', decided_at: SERVER_NOW, decided_by_id: h.owner.id });
    expect(await voided(edit)).toBe(1);
    expect((await h.call('listEditProposals', {}, { session: h.owner.session })).body.items).toEqual([]);
  });
  it('S8 AC2: a token_sent edit is void after the scrap; applyEdit with its token says it is decided and the weights do not change', async () => {
    const { edit, digits, request } = await parked('TAG-8842', { tokenSent: true });
    expect((await editRow(h, edit)).status).toBe('token_sent');
    expect((await scrap(request)).status).toBe(200);
    expect(await editRow(h, edit)).toMatchObject({ status: 'void', void_reason: 'scrapped' });
    const weights = await pieceFacts(h, 'TAG-8842');
    expect(await apply(h, h.owner, edit, digits as string)).toEqual(refused(EDIT_MESSAGES.alreadyDecided));
    expect(await pieceFacts(h, 'TAG-8842')).toEqual(weights);
    expect(weights).toMatchObject({ status: 'scrapped', gross_units: 845_000, stone_units: 61_000 });
  });
  it('S8 AC5: a piece with no open edit scrapped writes no edit_voided entry', async () => {
    await addEditPiece(h, 'TAG-8843', { grossUnits: 845_000, stoneUnits: 61_000 });
    const made = await requestScrapOn(h, 'TAG-8843', REASON, h.rajesh.session);
    const before = Number((await h.pool.query(`select count(*) from audit_entries where shop_id = $1 and kind = 'edit_voided'`, [h.shop.shopId])).rows[0].count);
    expect((await scrap(made.body.id as string)).status).toBe(200);
    expect(Number((await h.pool.query(`select count(*) from audit_entries where shop_id = $1 and kind = 'edit_voided'`, [h.shop.shopId])).rows[0].count)).toBe(before);
  });
  it('S8 AC3: a forced recovery failure rolls the scrap back and the open edit stays open', async () => {
    const { edit, request } = await parked('TAG-8844');
    await h.pool.query(`update pieces set stone_units = gross_units where shop_id = $1 and tag_no = 'TAG-8844'`, [h.shop.shopId]);
    const pool = await h.pool.query('select balance_units from metal_pools where shop_id = $1', [h.shop.shopId]);
    expect(await scrap(request)).toEqual(refused('TAG-8844 has no gold weight to put back in the pool.'));
    expect((await editRow(h, edit)).status).toBe('proposed');
    expect(await voided(edit)).toBe(0);
    expect((await pieceFacts(h, 'TAG-8844')).status).toBe('with_owner');
    expect((await h.pool.query('select balance_units from metal_pools where shop_id = $1', [h.shop.shopId])).rows).toEqual(pool.rows);
    expect((await h.call('listEditProposals', {}, { session: h.owner.session })).body.items).toHaveLength(1);
  });
});
