/**
 * Stopped and billed pieces are frozen on the server (EP-22-S8): a stopped piece cannot be sold
 * and its weights wait for the owner; a billed piece's state, weights and tag are locked for
 * every role. The stop and clear operations are EP-24; until then the fixture movePieceState
 * calls the transition module as EP-24 will, and writePieceWeights stands for any weight write.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { outboxOf, pieceRow, refused, type StockHarness, seedPiece, startStockHarness } from './stock-test-helpers.js';
import { assertPieceWritable } from '../../src/stock/index.js';

describeDb('frozen pieces (EP-22-S8)', () => {
  let h: StockHarness;
  let owner: string;
  beforeAll(async () => {
    h = await startStockHarness();
    owner = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Sanjay Seth', role: 'owner' }));
  });
  afterAll(async () => {
    await h?.close();
  });
  const move = (session: string, tag: string, to: string, reason?: string) =>
    h.call('movePieceState', { pieceIds: [tag], to, operation: 'test_move', ...(reason ? { reason } : {}) }, { session });

  it('S8 AC1: TAG-8802 stopped from in stock cannot be sold, and nothing changes', async () => {
    await seedPiece(h, 'TAG-8802', { status: 'stopped', prevStatus: 'in_stock' });
    const before = await pieceRow(h, 'TAG-8802');
    expect(await h.call('sellPiece', { pieceId: 'TAG-8802' }, { session: h.session })).toEqual(
      refused('This piece is stopped. Only the owner can start it again.'),
    );
    // EP-24-S2 AC3: a scrap or any move other than back to in stock gets the same sentence.
    for (const to of ['scrapped', 'billed', 'draft'] as const) {
      expect(await move(owner, 'TAG-8802', to)).toEqual(refused('This piece is stopped. Only the owner can start it again.'));
    }
    expect(await pieceRow(h, 'TAG-8802')).toEqual(before);
    const { rows } = await h.pool.query('select count(*)::int as n from stock_outs where shop_id = $1', [h.shop.shopId]);
    expect(rows[0].n).toBe(0);
  });

  it('S8 rule: a stopped piece\'s weights cannot be written', async () => {
    await seedPiece(h, 'TAG-8803', { status: 'stopped', prevStatus: 'in_stock' });
    expect(await h.call('writePieceWeights', { pieceId: 'TAG-8803', grossG: '48.6100' }, { session: owner })).toEqual(
      refused('This piece is stopped. Only the owner can start it again.'),
    );
    expect((await pieceRow(h, 'TAG-8803')).gross_units).toBe(486500);
  });

  it('S8 AC2: TAG-7914 billed refuses a change of state or weights, for the owner too', async () => {
    await seedPiece(h, 'TAG-7914');
    expect((await h.call('sellPiece', { pieceId: 'TAG-7914' }, { session: h.session })).status).toBe(200);
    const before = await pieceRow(h, 'TAG-7914');
    const locked = refused('TAG-7914 is billed. Its weights are locked.');
    for (const session of [h.session, owner]) {
      expect(await h.call('writePieceWeights', { pieceId: 'TAG-7914', grossG: '48.6100' }, { session })).toEqual(locked);
      for (const to of ['in_stock', 'stopped', 'scrapped', 'draft']) expect(await move(session, 'TAG-7914', to)).toEqual(locked);
    }
    expect(await pieceRow(h, 'TAG-7914')).toEqual(before);
    // The one guard covers gross, stones, status and tag on every write path (EP-25 calls it too).
    for (const field of ['grossG', 'stoneG', 'status', 'tagNo'] as const) {
      expect(() => assertPieceWritable({ tagNo: 'TAG-7914', status: 'billed' }, [field])).toThrow(locked.body.message);
      expect(() => assertPieceWritable({ tagNo: 'TAG-7001', status: 'scrapped' }, [field])).toThrow('TAG-7001 is scrapped.');
    }
    expect(() => assertPieceWritable({ tagNo: 'TAG-8841', status: 'in_stock' }, ['grossG', 'tagNo'])).not.toThrow();
    expect(() => assertPieceWritable({ tagNo: 'TAG-8802', status: 'stopped' }, ['tagNo'])).not.toThrow();
  });

  it('S8 AC3, AC4 (server): raising a problem records "Problem raised", clearing it records "Problem cleared" and keeps the old in_stock_at', async () => {
    const inStockAt = new Date('2026-09-14T06:00:00Z');
    await seedPiece(h, 'TAG-8804', { inStockAt });
    const raised = await move(h.session, 'TAG-8804', 'stopped', 'Stone loose on the clasp');
    expect(raised.status).toBe(200);
    const stoppedRow = await pieceRow(h, 'TAG-8804');
    expect(stoppedRow).toMatchObject({ status: 'stopped', prev_status: 'in_stock' });
    expect(await outboxOf(h, 'problem.raised', 'TAG-8804')).toEqual([
      expect.objectContaining({ entity_type: 'piece', entity_version: stoppedRow.version, audience: { channels: ['role:staff', 'role:owner'] } }),
    ]);
    const cleared = await move(owner, 'TAG-8804', 'in_stock', 'Stone reset');
    expect(cleared.status).toBe(200);
    const back = await pieceRow(h, 'TAG-8804');
    expect(back).toMatchObject({ status: 'in_stock', prev_status: null, in_stock_at: inStockAt });
    expect(await outboxOf(h, 'problem.cleared', 'TAG-8804')).toEqual([
      expect.objectContaining({ entity_type: 'piece', entity_version: back.version, audience: { channels: ['role:staff', 'role:owner'] } }),
    ]);
    // A clear is not a release: no parcel event.
    expect(await outboxOf(h, 'parcel.released')).toEqual([]);
  });

  it('S8 rule: scrapping records "Piece scrapped" and a scrapped piece is frozen', async () => {
    await seedPiece(h, 'TAG-7001');
    expect((await move(owner, 'TAG-7001', 'scrapped', 'Broken beyond repair')).status).toBe(200);
    expect(await outboxOf(h, 'piece.scrapped', 'TAG-7001')).toHaveLength(1);
    expect(await move(owner, 'TAG-7001', 'in_stock')).toEqual(refused('TAG-7001 is scrapped.'));
    expect(await h.call('writePieceWeights', { pieceId: 'TAG-7001', grossG: '48.6100' }, { session: owner })).toEqual(
      refused('TAG-7001 is scrapped.'),
    );
  });
});
