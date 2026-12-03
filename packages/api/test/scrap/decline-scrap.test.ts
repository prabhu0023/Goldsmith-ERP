/**
 * Owner decline scrap (EP-27-S7, S1 AC3, S8 AC4): the real ownerDeclineScrap operation through the
 * production app. The piece goes back to in stock with its original in-stock time, the pool and
 * the ledger are not touched, open edits stay open.
 */
import { SCRAP_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { addParcel } from '../live/live-test-helpers.js';
import { checkPoolConsistency } from '../../src/pool/pool-consistency.js';
import type { StockOutHarness } from '../stock/stock-out-test-helpers.js';
import { addStockPiece, outboxOf, pieceRow, refused, transitionsOf } from '../stock/stock-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import {
  addScrapPiece,
  auditOfKind,
  DAY_MS,
  declineOn,
  outboxCount,
  ownerScrapOn,
  parkedWithRequest,
  POOL_UNITS,
  poolEntryCodes,
  poolUnits,
  requestScrapOn,
  scrapRows,
  startScrapHarness,
} from './scrap-test-helpers.js';
const alreadyDecided = refused(SCRAP_MESSAGES.alreadyDecided);
describeDb('ownerDeclineScrap (EP-27-S7)', () => {
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startScrapHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S7 AC1, AC2, AC3: the owner declines SR-101; the piece is back in stock with its old time and the pool and ledger do not move', async () => {
    await parkedWithRequest(h, 'SR-101', 'TAG-7701');
    const before = await pieceRow(h, 'TAG-7701');
    const codes = await poolEntryCodes(h);
    expect(await declineOn(h, 'SR-101')).toEqual({ status: 200, body: { ok: true } });
    expect(await pieceRow(h, 'TAG-7701')).toMatchObject({
      status: 'in_stock',
      prev_status: null,
      version: before.version + 1,
      in_stock_at: before.in_stock_at,
    });
    expect(before.in_stock_at).toEqual(new Date(SERVER_NOW.getTime() - 108 * DAY_MS));
    expect(await transitionsOf(h, 'TAG-7701')).toEqual([
      expect.objectContaining({ from_status: 'with_owner', to_status: 'in_stock', operation: 'scrap_declined', actor_name: 'Sanjay Seth' }),
    ]);
    expect(await scrapRows(h, 'TAG-7701')).toEqual([
      expect.objectContaining({
        code: 'SR-101',
        status: 'declined',
        decided_by_id: h.ownerId,
        decided_by_name: 'Sanjay Seth',
        decided_at: SERVER_NOW,
        pool_entry_code: null,
      }),
    ]);
    expect(await poolUnits(h)).toBe(POOL_UNITS);
    expect(await poolEntryCodes(h)).toEqual(codes);
    expect(await checkPoolConsistency(h.pool, h.shop)).toMatchObject({ ok: true, balanceUnits: POOL_UNITS });
    expect(await outboxOf(h, 'piece.scrapped', 'TAG-7701')).toEqual([]);
    // EP-27-S10: the decline queues "Scrap request declined" for staff and the owner, at the piece's new version.
    expect(await outboxOf(h, 'scrap.declined', 'TAG-7701')).toEqual([
      expect.objectContaining({ entity_type: 'piece', entity_version: before.version + 1, payload: { requestId: 'SR-101' }, audience: { channels: ['role:staff', 'role:owner'] } }),
    ]);
    expect(await outboxOf(h, 'metal_pool.changed')).toEqual([]);
    expect(await auditOfKind(h, 'scrap_declined')).toHaveLength(1);
    const listed = await h.call('listPieces', { filter: 'can_sell', pageSize: 200 }, { session: h.session });
    expect((listed.body.items as { tagNo: string }[]).map((p) => p.tagNo)).toContain('TAG-7701');
    expect((await h.call('readPiece', { tagNo: 'TAG-7701' }, { session: h.session })).body.piece).toMatchObject({ status: 'in_stock', scrapRequest: null });
  });
  it('S7 AC5, S6 AC3: a decided request is refused, whether it was declined or scrapped, and nothing is written', async () => {
    const version = (await pieceRow(h, 'TAG-7701')).version;
    expect(await declineOn(h, 'SR-101')).toEqual(alreadyDecided);
    expect(await ownerScrapOn(h, 'SR-101')).toEqual(alreadyDecided);
    expect((await pieceRow(h, 'TAG-7701')).version).toBe(version);
    expect(await poolUnits(h)).toBe(POOL_UNITS);
    expect(await auditOfKind(h, 'scrap_declined')).toHaveLength(1);
    expect(await auditOfKind(h, 'scrap_marked')).toEqual([]);
  });
  it('S1 AC3: after a decline the same piece can be asked about again and the new request is pending', async () => {
    const made = await requestScrapOn(h, 'TAG-7701', 'Still unsold after the decline.');
    expect(made).toEqual({ status: 200, body: { ok: true, id: 'SR-102' } });
    expect((await scrapRows(h, 'TAG-7701')).map((r) => [r.code, r.status])).toEqual([
      ['SR-101', 'declined'],
      ['SR-102', 'pending'],
    ]);
    expect(await declineOn(h, 'SR-102')).toEqual({ status: 200, body: { ok: true } });
  });
  it('S7 AC4: staff and a karigar are refused with the owner sentence and nothing changes', async () => {
    await parkedWithRequest(h, 'SR-103', 'TAG-7703');
    const outbox = await outboxCount(h);
    for (const session of [h.session, h.deepak.session]) {
      expect(await declineOn(h, 'SR-103', session)).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'Only the owner can decline a scrap request.' },
      });
    }
    expect((await declineOn(h, 'SR-103', h.karigar.session)).status).toBe(403);
    expect((await pieceRow(h, 'TAG-7703')).status).toBe('with_owner');
    expect((await scrapRows(h, 'TAG-7703'))[0]).toMatchObject({ status: 'pending', decided_by_id: null });
    expect(await outboxCount(h)).toBe(outbox);
  });
  it('an unknown request is not found', async () => {
    expect(await declineOn(h, 'SR-999')).toEqual({ status: 404, body: { code: 'not_found', message: 'Scrap request SR-999 was not found.' } });
  });
  it('a stopped parked piece refuses the decline with the stopped sentence and the request stays pending', async () => {
    await parkedWithRequest(h, 'SR-104', 'TAG-7704');
    await h.pool.query(`update pieces set status = 'stopped', prev_status = 'with_owner' where shop_id = $1 and tag_no = 'TAG-7704'`, [h.shop.shopId]);
    expect((await declineOn(h, 'SR-104')).status).toBe(422);
    expect((await pieceRow(h, 'TAG-7704')).status).toBe('stopped');
    expect((await scrapRows(h, 'TAG-7704'))[0].status).toBe('pending');
  });
  it('S7 pin: declining a piece that came from a parcel also emits parcel.released (FU-EP27-04), one without a parcel does not; each decline emits scrap.declined', async () => {
    const parcel = await addParcel(h.pool, h.shop, 'BATCH-2026-070', await addKarigar(h.pool, h.shop, 'KG-27'));
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-7705', status: 'with_owner', parcelId: parcel, grossUnits: 845_000, stoneUnits: 61_000, inStockAt: new Date(SERVER_NOW.getTime() - 108 * DAY_MS) });
    await h.pool.query(
      `insert into scrap_requests (shop_id, code, piece_id, reason, requested_by_id, requested_by_name, requested_at, status)
       select $1, 'SR-105', id, 'Cracked clasp, beyond repair', $2, 'Rajesh Verma', $3, 'pending' from pieces where shop_id = $1 and tag_no = 'TAG-7705'`,
      [h.shop.shopId, h.userId, SERVER_NOW],
    );
    expect(await outboxOf(h, 'parcel.released')).toEqual([]);
    expect((await declineOn(h, 'SR-105')).status).toBe(200);
    expect(await outboxOf(h, 'parcel.released', 'BATCH-2026-070')).toHaveLength(1);
    expect(await outboxOf(h, 'scrap.declined', 'TAG-7705')).toHaveLength(1);
    const released = (await outboxOf(h, 'parcel.released')).length;
    await addScrapPiece(h, 'TAG-7706', 'with_owner');
    await h.pool.query(
      `insert into scrap_requests (shop_id, code, piece_id, reason, requested_by_id, requested_by_name, requested_at, status)
       select $1, 'SR-106', id, 'Cracked clasp, beyond repair', $2, 'Rajesh Verma', $3, 'pending' from pieces where shop_id = $1 and tag_no = 'TAG-7706'`,
      [h.shop.shopId, h.userId, SERVER_NOW],
    );
    expect((await declineOn(h, 'SR-106')).status).toBe(200);
    expect(await outboxOf(h, 'parcel.released')).toHaveLength(released);
    expect(await outboxOf(h, 'scrap.declined', 'TAG-7706')).toHaveLength(1);
  });
});
