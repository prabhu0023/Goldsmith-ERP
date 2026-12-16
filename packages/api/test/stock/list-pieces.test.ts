/**
 * List Pieces (EP-22-S3, S4): the stock list under one chip with every chip's count from the
 * server, newest first, cursor paging, and search by tag, HUID, name or collection. The shop holds
 * 42 pieces in stock, 5 With QC (2 draft, 2 with the owner, 1 stopped), 23 billed (9 of them the
 * only piece of a sold-out design) and 1 scrapped.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addDesign, type DesignHarness, startDesignHarness } from '../designs/design-test-helpers.js';
import { addStockPiece } from './stock-test-helpers.js';
type Card = Record<string, unknown> & { tagNo: string; status: string; inStockAt: string | null; name: string; collection: string | null };
const CARD_KEYS = [
  'tagNo',
  'name',
  'purity',
  'style',
  'collection',
  'huid',
  'status',
  'version',
  'grossG',
  'stoneG',
  'pureGoldG',
  'inStockAt',
  'soldAt',
  'photoFileId',
  'set',
];
const TOTALS = { canSell: 42, withQc: 5, soldOut: 9, billed: 23 };
describeDb('listPieces (EP-22-S3, S4)', () => {
  let h: DesignHarness;
  beforeAll(async () => {
    h = await startDesignHarness();
    const add = (piece: Parameters<typeof addStockPiece>[2]) => addStockPiece(h.pool, h.shop, piece);
    await add({
      tagNo: 'TAG-8841',
      name: 'Antique Kundan Choker',
      purity: '22K',
      style: 'Kundan',
      collection: 'Festive Bridal 2026',
      huid: '9X82K1',
      inStockAt: new Date('2026-11-20T05:00:00Z'),
    });
    // 41 older pieces in stock, one a minute apart; three in the bridal collection, one named "Bridal".
    for (let n = 1; n <= 41; n += 1) {
      await add({
        tagNo: n === 41 ? 'TAG-0126-8841' : `TAG-${String(7000 + n)}`,
        name: n === 7 ? 'Bridal Rani Haar' : n === 9 ? '100% Gold Coin' : n === 11 ? 'Coin_set' : `Stock piece ${n}`,
        collection: n % 13 === 0 ? 'Festive Bridal 2026' : null,
        inStockAt: new Date(Date.parse('2026-11-01T05:00:00Z') + n * 60_000),
      });
    }
    for (const [tagNo, status] of [
      ['TAG-9101', 'draft'],
      ['TAG-9102', 'draft'],
      ['TAG-9103', 'with_owner'],
      ['TAG-9104', 'with_owner'],
      ['TAG-8802', 'stopped'],
    ] as const) {
      await add({ tagNo, status, taggedAt: new Date('2026-11-15T05:00:00Z'), inStockAt: status === 'stopped' ? new Date('2026-11-02T05:00:00Z') : null });
    }
    for (let n = 1; n <= 23; n += 1) {
      const designId = n <= 9 ? await addDesign(h, { code: `DS-0${10 + n}`, name: `Sold design ${n}` }) : null;
      await add({
        tagNo: `TAG-6${String(100 + n)}`,
        name: n === 1 ? 'Bridal Necklace' : `Billed piece ${n}`,
        status: 'billed',
        inStockAt: new Date('2026-10-01T05:00:00Z'),
        soldAt: new Date(Date.parse('2026-11-10T05:00:00Z') + n * 60_000),
        designId,
      });
    }
    await add({ tagNo: 'TAG-6200', status: 'scrapped' });
    // A design with a piece in stock is not sold out.
    const inStock = await addDesign(h, { code: 'DS-050', name: 'Antique Jhumka' });
    await h.pool.query('update pieces set design_id = $2 where shop_id = $1 and tag_no = $3', [h.shop.shopId, inStock, 'TAG-7001']);
  });
  afterAll(async () => {
    await h?.close();
  });
  const list = (body: Record<string, unknown>, session = h.session) => h.call('listPieces', body, { session });
  const items = (res: { body: Record<string, unknown> }) => res.body.items as Card[];
  const tags = (res: { body: Record<string, unknown> }) => items(res).map((c) => c.tagNo);
  async function all(body: Record<string, unknown>): Promise<Card[]> {
    const out: Card[] = [];
    let cursor: string | undefined;
    do {
      const res = await list({ ...body, pageSize: 20, ...(cursor ? { cursor } : {}) });
      expect(res.status).toBe(200);
      out.push(...items(res));
      cursor = (res.body.nextCursor as string | null) ?? undefined;
    } while (cursor);
    return out;
  }
  describe('S3', () => {
    it('AC1: the chip counts come from the server for the whole shop, not from the loaded page', async () => {
      const res = await list({ pageSize: 5 });
      expect(res.status).toBe(200);
      expect(items(res)).toHaveLength(5);
      expect(res.body.counts).toEqual(TOTALS);
      expect((await list({ filter: 'with_qc' }, h.owner)).body.counts).toEqual(TOTALS);
    });
    it('AC2: "Can sell" is newest first by inStockAt, and the TAG-8841 card has its weights and no price', async () => {
      const res = await list({});
      expect(res.body).toMatchObject({ ok: true, pageSize: 50, nextCursor: null });
      const cards = items(res);
      expect(cards[0]).toEqual({
        tagNo: 'TAG-8841',
        name: 'Antique Kundan Choker',
        purity: '22K',
        style: 'Kundan',
        collection: 'Festive Bridal 2026',
        huid: '9X82K1',
        status: 'in_stock',
        version: 1,
        grossG: '48.6500',
        stoneG: '7.0600',
        pureGoldG: '41.5900',
        inStockAt: '2026-11-20T05:00:00.000Z',
        soldAt: null,
        photoFileId: null,
        set: null,
      });
      const times = cards.map((c) => c.inStockAt as string);
      expect(times).toEqual([...times].sort().reverse());
    });
    it('AC3: "Can sell" holds only in-stock pieces, and no card has a held, reserved or value field', async () => {
      const cards = await all({ filter: 'can_sell' });
      expect(cards).toHaveLength(42);
      expect(new Set(cards.map((c) => c.status))).toEqual(new Set(['in_stock']));
      for (const card of cards) expect(Object.keys(card)).toEqual(CARD_KEYS);
    });
    it('AC4 (paging): later pages load by cursor with no piece twice', async () => {
      const first = await list({ pageSize: 20 });
      expect(first.body.nextCursor).toEqual(expect.any(String));
      const cards = await all({});
      expect(cards).toHaveLength(42);
      expect(new Set(cards.map((c) => c.tagNo)).size).toBe(42);
      expect(cards.slice(0, 20).map((c) => c.tagNo)).toEqual(tags(first));
    });
    it('the other chips: With QC is draft, with the owner and stopped; Billed is by sale time, newest first', async () => {
      const qc = await all({ filter: 'with_qc' });
      expect(qc.map((c) => c.tagNo).sort()).toEqual(['TAG-8802', 'TAG-9101', 'TAG-9102', 'TAG-9103', 'TAG-9104']);
      const billed = await all({ filter: 'billed' });
      expect(billed).toHaveLength(23);
      expect(billed[0].tagNo).toBe('TAG-6123');
      expect(new Set(billed.map((c) => c.status))).toEqual(new Set(['billed']));
    });
    it('AC5: a karigar is refused List Pieces', async () => {
      expect(await list({}, h.karigarSession)).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
      });
    });
    it('a cursor that is not one the server gave is a validation refusal', async () => {
      const res = await list({ cursor: 'not-a-cursor' });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', field: 'cursor' });
    });
  });
  describe('S4', () => {
    it('AC1: "8841" finds TAG-8841 by its end (and TAG-0126-8841); "TAG-8841" finds the same piece', async () => {
      expect(tags(await list({ q: '8841' })).sort()).toEqual(['TAG-0126-8841', 'TAG-8841']);
      const exact = await list({ q: 'tag-8841' });
      expect(tags(exact)).toEqual(['TAG-8841']);
      expect(items(exact)[0].name).toBe('Antique Kundan Choker');
    });
    it('a scanned barcode (digits only, MMYYNNNN) finds the tag it stands for, and only that tag', async () => {
      expect(tags(await list({ q: '01268841' }))).toEqual(['TAG-0126-8841']);
      expect(tags(await list({ q: ' 01268841\n' }))).toEqual(['TAG-0126-8841']);
      expect(tags(await list({ q: '01268842' }))).toEqual([]);
    });
    it('AC2: the HUID matches ignoring case', async () => {
      expect(tags(await list({ q: '9x82k1' }))).toEqual(['TAG-8841']);
    });
    it('AC3: "bridal" under Can sell gives every in-stock piece whose name or collection has it, and no billed piece', async () => {
      const found = await all({ q: '  bridal ' });
      expect(found.map((c) => c.tagNo).sort()).toEqual(['TAG-7007', 'TAG-7013', 'TAG-7026', 'TAG-7039', 'TAG-8841']);
      expect(found.every((c) => c.status === 'in_stock')).toBe(true);
      expect(tags(await list({ filter: 'billed', q: 'bridal' }))).toEqual(['TAG-6101']);
    });
    it('AC5: no match is an empty page, and the counts still show the totals', async () => {
      const res = await list({ q: 'peacock' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ items: [], nextCursor: null, counts: TOTALS });
    });
    it('the term is taken literally: "%" and "_" match only themselves', async () => {
      expect(tags(await list({ q: '%' }))).toEqual(['TAG-7009']);
      expect(tags(await list({ q: 'n_s' }))).toEqual(['TAG-7011']);
      // As a wildcard, "k_p" would match every "Stock piece".
      expect(tags(await list({ q: 'k_p' }))).toEqual([]);
    });
    it('a term over 60 characters is a validation refusal on q; 60 is accepted', async () => {
      const long = await list({ q: 'x'.repeat(61) });
      expect(long.status).toBe(400);
      expect(long.body).toMatchObject({ code: 'validation', field: 'q' });
      expect((await list({ q: 'x'.repeat(60) })).status).toBe(200);
    });
  });
});
