/**
 * List Aged pieces (EP-27-S9 server side): in-stock pieces older than the shop's ageing threshold,
 * oldest first, in shop days (Asia/Kolkata). The harness day is 21 November 2026 at 15:30 in the
 * shop. Also S9 AC2 and AC3: two separate requestScrap calls by the owner, and one piece sold first.
 */
import { SCRAP_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { type StockOutHarness, SALE } from '../stock/stock-out-test-helpers.js';
import { addStockPiece, pieceRow, refused } from '../stock/stock-test-helpers.js';
import { DAY_MS, requestScrapOn, scrapRows, startScrapHarness } from './scrap-test-helpers.js';
const HOUR = 60 * 60 * 1000;
const ago = (ms: number) => new Date(SERVER_NOW.getTime() - ms);
describeDb('listAgedPieces (EP-27-S9)', () => {
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startScrapHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const setThreshold = (days: number | null) =>
    h.pool.query('update settings set ageing_threshold_days = $2 where shop_id = $1', [h.shop.shopId, days]);
  const list = (session: string, input: Record<string, unknown> = {}) => h.call('listAgedPieces', input, { session });
  const piece = (tagNo: string, inStockAt: Date, extra: { status?: 'in_stock' | 'with_owner' | 'billed' } = {}) =>
    addStockPiece(h.pool, h.shop, { tagNo, name: `Piece ${tagNo}`, purity: '22K', grossUnits: 845_000, stoneUnits: 61_000, inStockAt, ...extra });
  const tags = (res: { body: Record<string, unknown> }) => (res.body.items as { tagNo: string }[]).map((i) => i.tagNo);
  it('S9 AC5: with no threshold set the owner gets an empty page and no error', async () => {
    await piece('TAG-7701', ago(108 * DAY_MS));
    await setThreshold(null);
    expect(await list(h.owner)).toEqual({ status: 200, body: { ok: true, items: [], nextCursor: null, pageSize: 50 } });
  });
  it('S9 AC1: with 90 days only pieces older than 90 shop days are listed, oldest first, a piece at exactly 90 days is not', async () => {
    // Same moment for the two 100-day pieces: the tag number breaks the tie.
    await piece('TAG-7790', ago(100 * DAY_MS));
    await piece('TAG-7780', ago(100 * DAY_MS));
    await piece('TAG-7791', ago(91 * DAY_MS));
    // 90 shop days old at the start of that day and at its end: neither is listed.
    await piece('TAG-7792', ago(90 * DAY_MS));
    await piece('TAG-7793', ago(90 * DAY_MS + 15 * HOUR));
    // One hour before that day began: 91 shop days.
    await piece('TAG-7794', ago(90 * DAY_MS + 16 * HOUR));
    await piece('TAG-7795', ago(10 * DAY_MS));
    // Old pieces that are not in stock are not listed.
    await piece('TAG-7796', ago(200 * DAY_MS), { status: 'with_owner' });
    await piece('TAG-7797', ago(200 * DAY_MS), { status: 'billed' });
    await setThreshold(90);
    const res = await list(h.owner);
    expect(res.status).toBe(200);
    expect(tags(res)).toEqual(['TAG-7701', 'TAG-7780', 'TAG-7790', 'TAG-7791', 'TAG-7794']);
    expect((res.body.items as unknown[])[0]).toEqual({ tagNo: 'TAG-7701', name: 'Piece TAG-7701', purity: '22K', daysInStock: 108, pureGoldG: '78.4000' });
    expect((res.body.items as { daysInStock: number }[]).map((i) => i.daysInStock)).toEqual([108, 100, 100, 91, 91]);
    expect(res.body).toMatchObject({ nextCursor: null, pageSize: 50 });
  });
  it('paging: a page of two carries a cursor and the pages together give the same list in the same order', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: { status: number; body: Record<string, unknown> } = await list(h.owner, cursor === null ? { pageSize: 2 } : { pageSize: 2, cursor });
      expect(res.status).toBe(200);
      seen.push(...tags(res));
      cursor = res.body.nextCursor as string | null;
      pages += 1;
    } while (cursor !== null && pages < 10);
    expect(pages).toBe(3);
    expect(seen).toEqual(['TAG-7701', 'TAG-7780', 'TAG-7790', 'TAG-7791', 'TAG-7794']);
    const bad = await list(h.owner, { cursor: 'not-a-cursor' });
    expect(bad.status).toBe(400);
  });
  it('a larger threshold lists fewer pieces and a threshold of 108 lists none (108 days is not above 108)', async () => {
    await setThreshold(100);
    expect(tags(await list(h.owner))).toEqual(['TAG-7701']);
    await setThreshold(108);
    expect(tags(await list(h.owner))).toEqual([]);
    await setThreshold(90);
  });
  it('S9 AC5: staff and a karigar are refused with the owner sentence', async () => {
    for (const session of [h.session, h.deepak.session, h.karigar.session]) {
      expect(await list(session)).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'Only the owner can see the pieces sitting too long.' },
      });
    }
  });
  it('S9 AC2: two separate requestScrap calls by the owner give two pending requests by Sanjay and both pieces are with the owner', async () => {
    const first = await requestScrapOn(h, 'TAG-7780', 'Sitting for 100 days.', h.owner);
    const second = await requestScrapOn(h, 'TAG-7790', 'Sitting for 100 days.', h.owner);
    expect([first, second]).toEqual([
      { status: 200, body: { ok: true, id: 'SR-001' } },
      { status: 200, body: { ok: true, id: 'SR-002' } },
    ]);
    expect((await scrapRows(h)).map((r) => [r.code, r.tag_no, r.status, r.requested_by_id])).toEqual([
      ['SR-001', 'TAG-7780', 'pending', h.ownerId],
      ['SR-002', 'TAG-7790', 'pending', h.ownerId],
    ]);
    expect((await pieceRow(h, 'TAG-7780')).status).toBe('with_owner');
    expect((await pieceRow(h, 'TAG-7790')).status).toBe('with_owner');
    // A parked piece leaves the aged list.
    expect(tags(await list(h.owner))).toEqual(['TAG-7701', 'TAG-7791', 'TAG-7794']);
  });
  it('S9 AC3: one picked piece sold first is refused and the other request still exists', async () => {
    const sold = await h.call('stockOut', { tagNos: ['TAG-7794'], ...SALE }, { session: h.deepak.session });
    expect(sold.status).toBe(200);
    const results = [await requestScrapOn(h, 'TAG-7794', 'Sitting for 91 days.', h.owner), await requestScrapOn(h, 'TAG-7791', 'Sitting for 91 days.', h.owner)];
    expect(results[0]).toEqual(refused(SCRAP_MESSAGES.notInStock('TAG-7794')));
    expect(results[1]).toEqual({ status: 200, body: { ok: true, id: 'SR-003' } });
    expect((await scrapRows(h)).map((r) => r.code)).toEqual(['SR-001', 'SR-002', 'SR-003']);
    expect((await pieceRow(h, 'TAG-7794')).status).toBe('billed');
  });
});
