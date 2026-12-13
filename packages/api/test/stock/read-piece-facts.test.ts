/**
 * Read Piece facts and history for the piece drawer (EP-22-S5): pure gold from integer units,
 * maker, parcel and design by code, days in stock in Asia/Kolkata days, the reorder count, photos,
 * applied edits, the state history and the seller of a billed piece. The inclusions count of AC3
 * waits for piece inclusions (FU-062). Moves go through the fixture operations, which call the
 * EP-22 transition module; readPiece is the production handler.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { readPiece } from '../../src/services/read-piece.js';
import { addStoredFile, describeDb } from '../db/db-test-helpers.js';
import { addJob, addParcel } from '../live/live-test-helpers.js';
import { addEntry } from '../reference/reference-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { mutableClock } from '../support/test-clock.js';
import { addStockPiece, type StockHarness, startStockHarness } from './stock-test-helpers.js';
describeDb('readPiece facts and history (EP-22-S5)', () => {
  const clock = mutableClock(SERVER_NOW);
  let h: StockHarness;
  let pieceId: string;
  beforeAll(async () => {
    h = await startStockHarness({ clock, handlers: { readPiece } });
    const mahesh = (
      await insertScoped<{ id: string }>(h.pool, h.shop, 'karigars', {
        code: 'KG-02',
        name: 'Mahesh Soni',
        email: 'kg-02@example.com',
        wastage_bp: 80,
      })
    ).id;
    const parcelId = await addParcel(h.pool, h.shop, 'BATCH-2026-041', mahesh);
    const design = (
      await insertScoped<{ id: string }>(h.pool, h.shop, 'designs', {
        code: 'DS-001',
        name: 'Antique Kundan Choker',
        category_id: await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-001', name: 'Choker' }),
        style_id: await addEntry(h.pool, h.shop, 'styles', { code: 'STY-001', name: 'Kundan' }),
      })
    ).id;
    for (let n = 1; n <= 3; n += 1) {
      const code = `MO-2026-10${n}`;
      await insertScoped(h.pool, h.shop, 'order_copies', {
        code,
        job_id: await addJob(h.pool, h.shop, code, mahesh),
        karigar_id: mahesh,
        design_id: design,
        target_gross_units: 486_500,
        target_net_units: 415_900,
        tolerance_units: 500,
        gold_issued_units: 450_000,
        allowance_bp: 80,
      });
    }
    pieceId = await addStockPiece(h.pool, h.shop, {
      tagNo: 'TAG-8841',
      name: 'Antique Kundan Choker',
      purity: '22K',
      style: 'Kundan',
      collection: 'Festive Bridal 2026',
      huid: '9X82K1',
      // 13 Asia/Kolkata days before the server's 21 Nov 2026.
      inStockAt: new Date('2026-11-08T05:00:00Z'),
      madeById: mahesh,
      parcelId,
      designId: design,
    });
    const edit = (code: string, values: Record<string, unknown>) =>
      insertScoped(h.pool, h.shop, 'piece_edits', { code, piece_id: pieceId, proposed_by_name: 'Rajesh Verma', ...values });
    await edit('ED-001', {
      field: 'grossG',
      before_units: 486_000,
      after_units: 486_500,
      status: 'applied',
      decided_by_id: h.userId,
      proposed_at: new Date('2026-11-09T05:00:00Z'),
      decided_at: new Date('2026-11-09T06:00:00Z'),
    });
    await edit('ED-002', {
      field: 'huid',
      before_text: '9X82K0',
      after_text: '9X82K1',
      status: 'applied',
      decided_by_id: h.userId,
      proposed_by_name: 'Deepak Rao',
      proposed_at: new Date('2026-11-10T05:00:00Z'),
      decided_at: new Date('2026-11-10T06:00:00Z'),
    });
    await edit('ED-003', { field: 'name', before_text: 'Choker', after_text: 'Kundan Choker', status: 'proposed' });
    for (const [n, position] of [
      [1, 2],
      [2, 1],
    ]) {
      const fileId = await addStoredFile(h.pool, h.shop, `FILE-2026-0000${n}`);
      await insertScoped(h.pool, h.shop, 'attachments', {
        code: `ATT-2026-0000${n}`,
        file_id: fileId,
        owner_type: 'piece',
        piece_id: pieceId,
        role: 'photo',
        position,
        attached_by_name: 'Rajesh Verma',
        attached_at: new Date('2026-11-08T05:00:00Z'),
      });
    }
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = async (tagNo: string) => {
    const res = await h.call('readPiece', { tagNo }, { session: h.session });
    expect(res.status).toBe(200);
    return (res.body as { piece: Record<string, unknown> }).piece;
  };
  it('AC1: pure gold is gross minus stones from integer units, and there is no price field', async () => {
    const piece = await read('TAG-8841');
    expect(piece).toMatchObject({ grossG: '48.6500', stoneG: '7.0600', pureGoldG: '41.5900' });
    expect(Object.keys(piece).filter((k) => /value|price|inr/i.test(k))).toEqual([]);
  });
  it('AC2: the facts: hallmark, maker by code, the parcel it came in with and 13 days in stock', async () => {
    expect(await read('TAG-8841')).toMatchObject({
      tagNo: 'TAG-8841',
      huid: '9X82K1',
      madeBy: { id: 'KG-02', name: 'Mahesh Soni' },
      parcelId: 'BATCH-2026-041',
      designId: 'DS-001',
      status: 'in_stock',
      daysInStock: 13,
      collection: 'Festive Bridal 2026',
    });
  });
  it('AC3: reordered 3 times; the 2 applied edits with old and new value, who asked and when; photos in order', async () => {
    const piece = await read('TAG-8841');
    expect(piece.reorderCount).toBe(3);
    expect(piece.edits).toEqual([
      { field: 'grossG', before: '48.6000', after: '48.6500', askedBy: 'Rajesh Verma', at: '2026-11-09T06:00:00.000Z' },
      { field: 'huid', before: '9X82K0', after: '9X82K1', askedBy: 'Deepak Rao', at: '2026-11-10T06:00:00.000Z' },
    ]);
    expect(piece.photoFileIds).toEqual(['FILE-2026-00002', 'FILE-2026-00001']);
  });
  it('a piece with no maker, parcel or design reads them as null, with no edits, photos or history', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8860' });
    expect(await read('TAG-8860')).toMatchObject({
      madeBy: null,
      parcelId: null,
      designId: null,
      reorderCount: null,
      soldBy: null,
      stockOut: null,
      photoFileIds: [],
      edits: [],
      history: [],
    });
  });
  it('AC4: days in stock count Asia/Kolkata days: in at 23:30 IST, read at 00:10 IST the next day is 1 day', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8850', inStockAt: new Date('2026-11-21T18:00:00Z') });
    clock.set(new Date('2026-11-21T18:40:00Z'));
    try {
      expect((await read('TAG-8850')).daysInStock).toBe(1);
    } finally {
      clock.set(SERVER_NOW);
    }
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8851', status: 'draft' });
    expect((await read('TAG-8851')).daysInStock).toBeNull();
  });
  it('the state history lists every move with who, when and why, oldest first', async () => {
    const move = async (to: string, operation: string, reason?: string) =>
      expect((await h.call('movePieceState', { pieceIds: ['TAG-8841'], to, operation, reason }, { session: h.session })).status).toBe(200);
    await move('stopped', 'raise_problem', 'Clasp is loose');
    clock.advance(60_000);
    await move('in_stock', 'clear_problem');
    clock.set(SERVER_NOW);
    expect((await read('TAG-8841')).history).toEqual([
      { from: 'in_stock', to: 'stopped', by: 'Rajesh Verma', at: '2026-11-21T10:00:00.000Z', reason: 'Clasp is loose' },
      { from: 'stopped', to: 'in_stock', by: 'Rajesh Verma', at: '2026-11-21T10:01:00.000Z', reason: null },
    ]);
  });
  it('AC5: a billed piece reads billed with its sale date and who sold it; its days stop at the sale', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-7914', inStockAt: new Date('2026-11-01T05:00:00Z') });
    expect((await h.call('sellPiece', { pieceId: 'TAG-7914' }, { session: h.deepak.session })).status).toBe(200);
    // 00:30 IST on 22 Nov: an in-stock piece would now be one day older.
    clock.advance(9 * 3_600_000);
    try {
      expect(await read('TAG-7914')).toMatchObject({
        status: 'billed',
        soldAt: SERVER_NOW.toISOString(),
        soldBy: 'Deepak Rao',
        stockOut: { id: 'SO-2026-001', invoiceNo: 'INV-SO-2026-001' },
        daysInStock: 20,
        history: [{ from: 'in_stock', to: 'billed', by: 'Deepak Rao', at: SERVER_NOW.toISOString(), reason: null }],
      });
    } finally {
      clock.set(SERVER_NOW);
    }
  });
  it('EP-26-S4: a lower-case or mixed-case tag resolves to the piece, as typed at the counter', async () => {
    for (const typed of ['tag-8841', 'Tag-8841']) expect((await read(typed)).tagNo).toBe('TAG-8841');
  });
  it('a scan of the printed barcode (digits only, MMYYNNNN) and the full tag both resolve to the piece; a tag with no digits-only form still reads as typed', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-0526-0001', name: 'Scan test ring', inStockAt: new Date('2026-11-08T05:00:00Z') });
    for (const typed of ['05260001', ' 05260001\n', 'TAG-0526-0001', 'tag-0526-0001']) expect((await read(typed)).tagNo, typed).toBe('TAG-0526-0001');
    expect((await read('tag-8841')).tagNo).toBe('TAG-8841');
    const res = await h.call('readPiece', { tagNo: '05260002' }, { session: h.session });
    expect(res.status).toBe(404);
  });
  it('EP-26-S11: the seller of the stock-out is who sold it when seller and recorder differ; the invoice number comes with it, no amount', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-7915' });
    const sold = await h.call('sellPiece', { pieceId: 'TAG-7915' }, { session: h.deepak.session });
    expect(sold.status).toBe(200);
    // Deepak recorded it, Rajesh is the seller.
    await h.pool.query(
      `update stock_outs set seller_user_id = $2 where shop_id = $1 and code = $3`,
      [h.shop.shopId, h.userId, sold.body.stockOutId],
    );
    const piece = await read('tag-7915');
    expect(piece).toMatchObject({
      status: 'billed',
      soldBy: 'Rajesh Verma',
      stockOut: { id: sold.body.stockOutId, invoiceNo: `INV-${String(sold.body.stockOutId)}` },
      history: [expect.objectContaining({ to: 'billed', by: 'Deepak Rao' })],
    });
    expect(Object.keys(piece.stockOut as object).sort()).toEqual(['id', 'invoiceNo']);
  });
  it('EP-26-S10: a piece that is not billed has no stock-out, even one that left stock before', async () => {
    expect((await read('TAG-8860')).stockOut).toBeNull();
    expect((await read('TAG-8841')).stockOut).toBeNull();
  });
});
