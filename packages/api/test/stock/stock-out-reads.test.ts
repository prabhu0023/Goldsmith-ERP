/**
 * Stock-out reads (EP-26-S4, S11, S13 server side): List Stock-outs, Read Stock-out and Read
 * Stock-out today, through the production app with the real stockOut handler making the sales.
 * The server clock moves between tests; each test that moves it uses a shop day of its own, so
 * the day totals do not mix.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { describeDb, newShop } from '../db/db-test-helpers.js';
import { newSession, newUser, SERVER_NOW } from '../support/api-harness.js';
import { mutableClock } from '../support/test-clock.js';
import { addStockPiece } from './stock-test-helpers.js';
import { SALE, type StockOutHarness, startStockOutHarness } from './stock-out-test-helpers.js';
describeDb('Stock-out reads (EP-26-S4, S11, S13)', () => {
  const clock = mutableClock(SERVER_NOW);
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startStockOutHarness({ clock });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** Move the server clock; sessions are kept alive so the move does not sign anyone out. */
  const setNow = async (at: Date) => {
    await h.pool.query(`update sessions set expires_at = '2030-01-01T00:00:00Z' where shop_id = $1`, [h.shop.shopId]);
    clock.set(at);
  };
  const stock = async (tag: string, grossUnits = 486_500, stoneUnits = 70_600) =>
    addStockPiece(h.pool, h.shop, { tagNo: tag, name: `Piece ${tag}`, purity: '22K', huid: `HU${tag.slice(-4)}`, grossUnits, stoneUnits });
  const sell = (tagNos: string[], extra: Record<string, unknown> = {}, session = h.session) =>
    h.call('stockOut', { tagNos, ...SALE, ...extra }, { session });
  const idOf = (res: Awaited<ReturnType<typeof sell>>) => {
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return String(res.body.id);
  };
  const today = async (session = h.session) => (await h.call('readStockOutToday', {}, { session })).body;
  const list = async (input: Record<string, unknown> = {}, session = h.session) => h.call('listStockOuts', input, { session });
  const keys = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.flatMap(keys);
    if (value !== null && typeof value === 'object') {
      return Object.entries(value).flatMap(([k, v]) => [k, ...keys(v)]);
    }
    return [];
  };
  it('a shop with no stock-outs answers an empty page and a day with 0 pieces and 0.0000 g', async () => {
    expect(await list()).toEqual({ status: 200, body: { ok: true, items: [], nextCursor: null, pageSize: 50 } });
    expect(await today()).toEqual({ ok: true, piecesOut: 0, pureGoldG: '0.0000' });
  });
  it('S13 AC1: 11 pieces out today with 2 124 000 units of pure gold read 11 and 212.4000 g, across sales', async () => {
    const tags = Array.from({ length: 11 }, (_, i) => `TAG-70${String(i + 1).padStart(2, '0')}`);
    for (const [i, tag] of tags.entries()) await stock(tag, 200_000, i === 10 ? 6_000 : 7_000);
    idOf(await sell(tags.slice(0, 4)));
    idOf(await sell(tags.slice(4), {}, h.deepak.session));
    expect(await today()).toEqual({ ok: true, piecesOut: 11, pureGoldG: '212.4000' });
    expect(await today(h.owner)).toEqual({ ok: true, piecesOut: 11, pureGoldG: '212.4000' });
  });
  it('S13 AC3: a sale at 23:50 IST counts for its own day and not at 00:10 the next day; 00:00:00.000 IST starts the new day', async () => {
    for (const tag of ['TAG-7101', 'TAG-7102', 'TAG-7103', 'TAG-7104']) await stock(tag);
    await setNow(new Date('2026-11-24T18:20:00Z')); // 23:50 IST on 24 Nov
    idOf(await sell(['TAG-7101', 'TAG-7102']));
    expect(await today()).toEqual({ ok: true, piecesOut: 2, pureGoldG: '83.1800' });
    await setNow(new Date('2026-11-24T18:40:00Z')); // 00:10 IST on 25 Nov
    expect(await today()).toEqual({ ok: true, piecesOut: 0, pureGoldG: '0.0000' });
    await setNow(new Date('2026-11-24T18:30:00Z')); // exactly 00:00 IST on 25 Nov
    idOf(await sell(['TAG-7103']));
    expect(await today()).toEqual({ ok: true, piecesOut: 1, pureGoldG: '41.5900' });
    await setNow(new Date('2026-11-24T18:29:59.999Z')); // the last millisecond of 24 Nov
    expect(await today()).toEqual({ ok: true, piecesOut: 2, pureGoldG: '83.1800' });
    await setNow(SERVER_NOW);
  });
  it('S13 AC4, S11: the record shows time, seller, recorder, reference, invoice number and its pieces in sale order, with no amount', async () => {
    await stock('TAG-7201', 486_500, 70_600);
    await stock('TAG-7202', 640_000, 65_100);
    await setNow(new Date('2026-12-02T05:00:00Z'));
    const id = idOf(await sell(['TAG-7202', 'TAG-7201'], { sellerId: h.deepak.id }));
    const res = await h.call('readStockOut', { stockOutId: id }, { session: h.session });
    expect(res).toEqual({
      status: 200,
      body: {
        ok: true,
        stockOut: {
          id,
          at: '2026-12-02T05:00:00.000Z',
          seller: { userId: h.deepak.id, name: 'Deepak Rao' },
          actor: { userId: h.userId, name: 'Rajesh Verma' },
          reference: SALE.reference,
          invoiceNo: SALE.invoiceNo,
          pieceCount: 2,
          pureGoldG: '99.0800',
          leadId: null,
          customerId: null,
          estimateId: null,
          pieces: [
            { tagNo: 'TAG-7202', name: 'Piece TAG-7202', purity: '22K', huid: 'HU7202', pureGoldG: '57.4900' },
            { tagNo: 'TAG-7201', name: 'Piece TAG-7201', purity: '22K', huid: 'HU7201', pureGoldG: '41.5900' },
          ],
        },
      },
    });
    expect(keys(res.body).filter((k) => /amount|price|value|inr/i.test(k))).toEqual([]);
    expect((await h.call('readStockOut', { stockOutId: id }, { session: h.owner })).status).toBe(200);
    await setNow(SERVER_NOW);
  });
  it('S4: an unknown stock-out and another shop\'s stock-out answer not_found', async () => {
    const other = await newShop(h.pool, 'Another shop');
    const otherUser = await newUser(h.pool, other, { name: 'Other Seller', role: 'staff' });
    await insertScoped(h.pool, other, 'stock_outs', {
      code: 'SO-901',
      seller_user_id: otherUser,
      actor_user_id: otherUser,
      billing_ref: 'REF-X',
      invoice_no: 'INV-X',
      at: SERVER_NOW,
    });
    for (const stockOutId of ['SO-999', 'SO-901']) {
      const res = await h.call('readStockOut', { stockOutId }, { session: h.session });
      expect([res.status, res.body.code], stockOutId).toEqual([404, 'not_found']);
    }
    expect(await newSession(h.pool, other, otherUser)).toBeTruthy();
  });
  it('a blank or missing stockOutId, an unknown field and a bad cursor are validation', async () => {
    for (const body of [{}, { stockOutId: '  ' }]) {
      const res = await h.call('readStockOut', body, { session: h.session });
      expect([res.status, res.body.code], JSON.stringify(body)).toEqual([400, 'validation']);
    }
    for (const cursor of ['not-a-cursor', Buffer.from(JSON.stringify(['2026-13-45 99:99:99+00', 'x'])).toString('base64url')]) {
      const res = await list({ cursor });
      expect([res.status, res.body.code], cursor).toEqual([400, 'validation']);
    }
    expect((await list({ pageSize: 0 })).status).toBe(400);
  });
  it('S13 AC5: a karigar is refused on all four stock-out reads, and the answer carries no data', async () => {
    const sentence = 'A karigar can only work on their own jobs.';
    for (const [op, body] of [
      ['listStockOuts', {}],
      ['readStockOut', { stockOutId: 'SO-101' }],
      ['readStockOutToday', {}],
      ['stockOut', { tagNos: ['TAG-7001'], ...SALE }],
    ] as const) {
      const res = await h.call(op, body, { session: h.karigar.session });
      expect([res.status, res.body.code, res.body.message], op).toEqual([403, 'forbidden', sentence]);
    }
  });
  it('lists newest first with the seller, recorder, counts and pure gold, and pages without a gap or repeat across equal times', async () => {
    const tags = Array.from({ length: 7 }, (_, i) => `TAG-73${String(i + 1).padStart(2, '0')}`);
    for (const tag of tags) await stock(tag);
    const sold: string[] = [];
    await setNow(new Date('2026-12-05T04:00:00Z'));
    sold.push(idOf(await sell([tags[0]])));
    await setNow(new Date('2026-12-05T04:01:00Z'));
    // Three sales at the same instant: the code's id breaks the tie.
    sold.push(idOf(await sell([tags[1], tags[2]], { sellerId: h.deepak.id })));
    sold.push(idOf(await sell([tags[3]])));
    sold.push(idOf(await sell([tags[4]], {}, h.deepak.session)));
    await setNow(new Date('2026-12-05T04:02:00Z'));
    sold.push(idOf(await sell([tags[5], tags[6]], {}, h.owner)));
    await setNow(SERVER_NOW);
    const whole = await list({ pageSize: 200 });
    expect(whole.status).toBe(200);
    const all = whole.body.items as Array<Record<string, unknown>>;
    const ids = all.map((r) => String(r.id));
    expect(ids[0]).toBe(sold[4]);
    expect(new Set(ids.slice(1, 4))).toEqual(new Set(sold.slice(1, 4)));
    expect(ids[4]).toBe(sold[0]);
    expect(all[0]).toEqual({
      id: sold[4],
      at: '2026-12-05T04:02:00.000Z',
      sellerName: 'Sanjay Seth',
      actorName: 'Sanjay Seth',
      reference: SALE.reference,
      invoiceNo: SALE.invoiceNo,
      pieceCount: 2,
      pureGoldG: '83.1800',
      leadId: null,
      customerId: null,
    });
    expect(all.find((r) => r.id === sold[1])).toMatchObject({ sellerName: 'Deepak Rao', actorName: 'Rajesh Verma', pieceCount: 2 });
    expect(keys(all).filter((k) => /amount|price|value|inr/i.test(k))).toEqual([]);
    for (const pageSize of [1, 2, 3]) {
      const walked: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 40; page += 1) {
        const res = await list({ pageSize, cursor });
        expect(res.status).toBe(200);
        expect(res.body.pageSize).toBe(pageSize);
        const items = res.body.items as Array<{ id: string }>;
        expect(items.length).toBeLessThanOrEqual(pageSize);
        walked.push(...items.map((r) => r.id));
        if (res.body.nextCursor === null) break;
        cursor = res.body.nextCursor as string;
      }
      expect(walked, `pageSize ${pageSize}`).toEqual(ids);
    }
  });
});
