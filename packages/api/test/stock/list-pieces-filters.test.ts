/**
 * List Pieces filters: category, purity, collection, pure gold weight band, added within, HUID.
 * Each narrows the list by AND, combines with the search term and the chip, pages inside the
 * filter, and leaves the counts and facets alone. Times are relative to the harness clock.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type DesignHarness, startDesignHarness } from '../designs/design-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addStockPiece } from './stock-test-helpers.js';
const daysAgo = (n: number) => new Date(SERVER_NOW.getTime() - n * 86_400_000);
/** Gross units for a pure gold weight in units of 0.0001 g, with 1 g of stones. */
const withStones = (pureUnits: number) => ({ grossUnits: pureUnits + 10_000, stoneUnits: 10_000 });
describeDb('listPieces filters', () => {
  let h: DesignHarness;
  beforeAll(async () => {
    h = await startDesignHarness();
    const add = (piece: Parameters<typeof addStockPiece>[2]) => addStockPiece(h.pool, h.shop, piece);
    // In stock, newest first: F05 (1 d), F01 (2 d), F02 and F04 (20 d), F03 (60 d), F06 (100 d).
    await add({ tagNo: 'TAG-F01', name: 'Bridal Haar', kind: 'Necklace', purity: '22K', collection: 'Bridal', huid: 'H1', ...withStones(50_000), inStockAt: daysAgo(2) });
    await add({ tagNo: 'TAG-F02', name: 'Plain band', kind: 'Ring', purity: '18K', collection: 'Daily', ...withStones(100_000), inStockAt: daysAgo(20) });
    await add({ tagNo: 'TAG-F03', name: 'Temple set', kind: 'Necklace', purity: '22K', collection: 'Bridal', huid: 'H3', ...withStones(250_000), inStockAt: daysAgo(60) });
    await add({ tagNo: 'TAG-F04', name: 'Thin ring', kind: 'Ring', purity: '22K', ...withStones(99_999), inStockAt: daysAgo(20) });
    await add({ tagNo: 'TAG-F05', name: 'Heavy ring', kind: 'Ring', purity: '18K', collection: 'Daily', huid: 'H5', ...withStones(600_000), inStockAt: daysAgo(1) });
    await add({ tagNo: 'TAG-F06', name: 'Old bangle', kind: 'Bangle', ...withStones(249_999), inStockAt: daysAgo(100) });
    // A category row beats the piece's own kind.
    await h.pool.query('update pieces set category_id = $2 where shop_id = $1 and tag_no = $3', [h.shop.shopId, h.entries['CAT-001'], 'TAG-F03']);
    await add({ tagNo: 'TAG-F07', status: 'with_owner', kind: 'Ring', purity: '22K', taggedAt: daysAgo(3), inStockAt: null });
    await add({ tagNo: 'TAG-F08', status: 'billed', kind: 'Ring', purity: '22K', inStockAt: daysAgo(100), soldAt: daysAgo(3) });
    await add({ tagNo: 'TAG-F09', status: 'billed', kind: 'Ring', purity: '18K', inStockAt: daysAgo(100), soldAt: daysAgo(50) });
  });
  afterAll(async () => {
    await h?.close();
  });
  const list = (body: Record<string, unknown>, session = h.session) => h.call('listPieces', body, { session });
  const tags = async (body: Record<string, unknown>) => {
    const res = await list(body);
    expect(res.status).toBe(200);
    return (res.body.items as { tagNo: string }[]).map((c) => c.tagNo).sort();
  };
  const sell = (body: Record<string, unknown>) => tags({ filter: 'can_sell', ...body });
  const F = (...n: number[]) => n.map((x) => `TAG-F0${x}`);
  it('category matches the category name, or the piece kind when it has none', async () => {
    expect(await sell({ category: 'Ring' })).toEqual(F(2, 4, 5));
    expect(await sell({ category: 'Necklace' })).toEqual(F(1));
    expect(await sell({ category: 'Temple Haram' })).toEqual(F(3));
  });
  it('purity and collection match exactly', async () => {
    expect(await sell({ purity: '22K' })).toEqual(F(1, 3, 4));
    expect(await sell({ purity: '18K' })).toEqual(F(2, 5));
    expect(await sell({ collection: 'Bridal' })).toEqual(F(1, 3));
    expect(await sell({ collection: 'Daily' })).toEqual(F(2, 5));
    expect(await sell({ collection: 'bridal' })).toEqual([]);
  });
  it('weight bands include the lower edge and exclude the upper one', async () => {
    expect(await sell({ weight: 'under_5' })).toEqual([]);
    expect(await sell({ weight: '5_10' })).toEqual(F(1, 4));
    expect(await sell({ weight: '10_25' })).toEqual(F(2, 6));
    expect(await sell({ weight: '25_50' })).toEqual(F(3));
    expect(await sell({ weight: '50_100' })).toEqual(F(5));
    expect(await sell({ weight: '100_200' })).toEqual([]);
    expect(await sell({ weight: 'over_400' })).toEqual([]);
  });
  it('within counts back from the server clock by the chip sort time', async () => {
    expect(await sell({ within: '7d' })).toEqual(F(1, 5));
    expect(await sell({ within: '30d' })).toEqual(F(1, 2, 4, 5));
    expect(await sell({ within: '90d' })).toEqual(F(1, 2, 3, 4, 5));
  });
  it('huid keeps pieces with or without one', async () => {
    expect(await sell({ huid: 'with' })).toEqual(F(1, 3, 5));
    expect(await sell({ huid: 'without' })).toEqual(F(2, 4, 6));
  });
  it('filters combine by AND', async () => {
    expect(await sell({ category: 'Ring', purity: '22K', within: '30d' })).toEqual(F(4));
    expect(await sell({ purity: '22K', huid: 'with', weight: '5_10' })).toEqual(F(1));
    expect(await sell({ category: 'Ring', collection: 'Bridal' })).toEqual([]);
  });
  it('filters combine with the search term', async () => {
    expect(await sell({ q: 'bridal' })).toEqual(F(1, 3));
    expect(await sell({ q: 'bridal', purity: '22K' })).toEqual(F(1, 3));
    expect(await sell({ q: 'bridal', purity: '18K' })).toEqual([]);
    expect(await sell({ q: 'bridal', within: '7d' })).toEqual(F(1));
    expect(await sell({ q: 'ring', huid: 'with' })).toEqual(F(5));
  });
  it('filters combine with the stock list', async () => {
    expect(await tags({ filter: 'with_qc', purity: '22K' })).toEqual(F(7));
    expect(await tags({ filter: 'with_qc', purity: '18K' })).toEqual([]);
    expect(await tags({ filter: 'with_qc', within: '7d', category: 'Ring' })).toEqual(F(7));
    // Billed pieces are ordered, and so filtered by time, on the sale time, not the stock time.
    expect(await tags({ filter: 'billed', within: '7d' })).toEqual(F(8));
    expect(await tags({ filter: 'billed', within: '90d', purity: '18K' })).toEqual(F(9));
    expect(await tags({ filter: 'billed', within: '30d', purity: '18K' })).toEqual([]);
  });
  it('paging stays inside the filter, with each match once', async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const res = await list({ filter: 'can_sell', purity: '22K', pageSize: 2, ...(cursor ? { cursor } : {}) });
      expect(res.status).toBe(200);
      seen.push(...(res.body.items as { tagNo: string }[]).map((c) => c.tagNo));
      cursor = (res.body.nextCursor as string | null) ?? undefined;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(2);
    expect(seen).toEqual(F(1, 4, 3)); // newest first: 2, 20 and 60 days ago
  });
  it('counts ignore the filters, and facets list the distinct sorted values of the chip', async () => {
    const counts = { canSell: 6, withQc: 1, billed: 2 };
    const facets = { categories: ['Bangle', 'Necklace', 'Ring', 'Temple Haram'], purities: ['18K', '22K'], collections: ['Bridal', 'Daily'] };
    const plain = await list({ filter: 'can_sell' });
    expect(plain.body.counts).toEqual(counts);
    expect(plain.body.facets).toEqual(facets);
    for (const body of [{ purity: '22K', huid: 'with' }, { q: 'bridal', weight: '5_10' }, { category: 'Ring', within: '7d' }]) {
      const res = await list({ filter: 'can_sell', ...body });
      expect(res.body.counts).toEqual(counts);
      expect(res.body.facets).toEqual(facets);
    }
    const qc = await list({ filter: 'with_qc' });
    expect(qc.body.facets).toEqual({ categories: ['Ring'], purities: ['22K'], collections: [] });
  });
  it('refuses an unknown weight, within or huid value, and a category over 80 characters', async () => {
    for (const field of ['weight', 'within', 'huid']) {
      const res = await list({ [field]: 'nope' });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', field });
    }
    const long = await list({ category: 'x'.repeat(81) });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({ code: 'validation', field: 'category' });
  });
  it('% and _ in category match only themselves', async () => {
    expect(await sell({ category: '%' })).toEqual([]);
    expect(await sell({ category: 'Rin_' })).toEqual([]);
    expect(await sell({ category: 'R%' })).toEqual([]);
  });
  it('a karigar is refused', async () => {
    expect(await list({ purity: '22K' }, h.karigarSession)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
  });
});
