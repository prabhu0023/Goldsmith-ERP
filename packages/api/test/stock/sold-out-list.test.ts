/**
 * List Sold-out designs (EP-22-S9): active designs with no piece in stock that have had one
 * (EP-15-S11), each with its most recent piece, the asked-for count and the maker to order
 * another from, named only while active. The server side of AC2 and AC4: a design leaves the
 * list when a piece of it is released into stock and comes back when that piece is billed.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { listSoldOutDesigns } from '../../src/designs/list-sold-out-designs.js';
import { listPieces } from '../../src/stock/list-pieces.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addDesign, type DesignHarness, startDesignHarness } from '../designs/design-test-helpers.js';
import { seedKarigar } from '../karigars/karigar-test-helpers.js';
import { addEntry } from '../reference/reference-test-helpers.js';
import { addStockPiece, outboxOf, type StockHarness, type StockPiece, seedDraftParcel, startStockHarness } from './stock-test-helpers.js';
type SoldOut = { designId: string; lastTagNo: string; reorderFrom: { id: string; name: string } | null };
describeDb('listSoldOutDesigns (EP-22-S9)', () => {
  describe('cards', () => {
    let h: DesignHarness;
    beforeAll(async () => {
      h = await startDesignHarness();
      const piece = (tagNo: string, designId: string, values: Omit<StockPiece, 'tagNo' | 'designId'>) =>
        addStockPiece(h.pool, h.shop, { tagNo, designId, purity: '22K', style: 'Antique', ...values });
      const billed = (soldAt: string) => ({ status: 'billed' as const, inStockAt: new Date('2026-06-01T05:00:00Z'), soldAt: new Date(soldAt) });
      const peacock = await addDesign(h, { code: 'DS-001', name: 'Peacock Ruby Pendant' });
      await piece('TAG-7914', peacock, { ...billed('2026-11-15T05:00:00Z'), madeById: h.ids['KG-04'] });
      const gone = await seedKarigar(h, 'KG-09', 'Ramesh Pillai', '+919840090909', 80, ['Temple'], null, 'deactivated');
      const temple = await addDesign(h, { code: 'DS-002', name: 'Temple Haram', styleId: 'STY-002' });
      await piece('TAG-7920', temple, { ...billed('2026-11-18T05:00:00Z'), madeById: gone });
      const two = await addDesign(h, { code: 'DS-003', name: 'Jadau Emerald Ring' });
      await piece('TAG-7930', two, { ...billed('2026-10-01T05:00:00Z'), madeById: h.ids['KG-01'] });
      await piece('TAG-7931', two, { ...billed('2026-11-10T05:00:00Z'), madeById: h.ids['KG-02'], purity: '18K' });
      const scrapped = await addDesign(h, { code: 'DS-004', name: 'Kasu Mala' });
      await piece('TAG-7940', scrapped, { status: 'scrapped', inStockAt: new Date('2026-09-01T05:00:00Z') });
      // Not sold out: a piece in stock, retired, no pieces, or only a draft.
      await piece('TAG-7950', await addDesign(h, { code: 'DS-005', name: 'Antique Jhumka' }), {});
      await piece('TAG-7960', await addDesign(h, { code: 'DS-006', name: 'Old design', status: 'retired' }), billed('2026-11-19T05:00:00Z'));
      await addDesign(h, { code: 'DS-007', name: 'New design' });
      await piece('TAG-7970', await addDesign(h, { code: 'DS-008', name: 'Draft design' }), { status: 'draft' });
      const lead = async (code: string, arrivedAt: string, designs: string[]) => {
        const row = await insertScoped<{ id: string }>(h.pool, h.shop, 'leads', { code, source: 'counter', arrived_at: new Date(arrivedAt) });
        for (const [position, designId] of designs.entries()) {
          await insertScoped(h.pool, h.shop, 'lead_items', { lead_id: row.id, position, design_id: designId, name: 'Pendant' });
        }
      };
      await lead('LD-2026-101', '2026-07-04T05:00:00Z', [peacock]);
      await lead('LD-2026-150', '2026-08-12T05:00:00Z', [peacock]);
      await lead('LD-2026-190', '2026-10-01T05:00:00Z', [peacock, peacock]);
    });
    afterAll(async () => {
      await h?.close();
    });
    const list = (body: Record<string, unknown>, session = h.session) => h.call('listSoldOutDesigns', body, { session });
    const ids = (res: { body: Record<string, unknown> }) => (res.body.items as SoldOut[]).map((d) => d.designId);
    it('AC1: the Peacock Ruby Pendant card: last tag, purity, style, asked 4 times since July, order another from Vijay', async () => {
      const res = await list({});
      expect(res.status).toBe(200);
      const card = (res.body.items as SoldOut[]).find((d) => d.designId === 'DS-001');
      expect(card).toEqual({
        designId: 'DS-001',
        name: 'Peacock Ruby Pendant',
        lastTagNo: 'TAG-7914',
        purity: '22K',
        style: 'Antique',
        askedCount: 4,
        firstAskedAt: '2026-07-04T05:00:00.000Z',
        reorderFrom: { id: 'KG-04', name: 'Vijay Kumar' },
        version: 1,
      });
    });
    it('lists only active sold-out designs, most recent piece first, and matches the "Sold out" chip count', async () => {
      const res = await list({});
      expect(ids(res)).toEqual(['DS-002', 'DS-001', 'DS-003', 'DS-004']);
      expect((await h.call('listPieces', {}, { session: h.owner })).body.counts).toMatchObject({ soldOut: 4 });
    });
    it('the card names the most recent piece and its maker', async () => {
      const card = ((await list({})).body.items as SoldOut[]).find((d) => d.designId === 'DS-003');
      expect(card).toMatchObject({ lastTagNo: 'TAG-7931', purity: '18K', reorderFrom: { id: 'KG-02', name: 'Mahesh Soni' } });
    });
    it('AC5: a maker who is no longer active is not named, and a piece with no maker names none', async () => {
      const items = (await list({})).body.items as SoldOut[];
      expect(items.find((d) => d.designId === 'DS-002')?.reorderFrom).toBeNull();
      expect(items.find((d) => d.designId === 'DS-004')?.reorderFrom).toBeNull();
    });
    it('pages by cursor', async () => {
      const first = await list({ pageSize: 3 });
      expect(ids(first)).toEqual(['DS-002', 'DS-001', 'DS-003']);
      const second = await list({ pageSize: 3, cursor: first.body.nextCursor });
      expect(ids(second)).toEqual(['DS-004']);
      expect(second.body.nextCursor).toBeNull();
      const bad = await list({ cursor: 'not-a-cursor' });
      expect(bad.status).toBe(400);
      expect(bad.body).toMatchObject({ code: 'validation', field: 'cursor' });
    });
    it('a karigar is refused List Sold-out designs', async () => {
      expect(await list({}, h.karigarSession)).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
      });
    });
  });
  describe('AC2, AC4 (server side): in and out of the list as pieces move', () => {
    let h: StockHarness;
    beforeAll(async () => {
      h = await startStockHarness({ handlers: { listSoldOutDesigns, listPieces } });
      const category = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-004', name: 'Meenakari Pendant' });
      const style = await addEntry(h.pool, h.shop, 'styles', { code: 'STY-005', name: 'Antique' });
      const design = async (code: string, name: string) =>
        (await insertScoped<{ id: string }>(h.pool, h.shop, 'designs', { code, name, category_id: category, style_id: style })).id;
      const peacock = await design('DS-001', 'Peacock Ruby Pendant');
      await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-7914', status: 'billed', designId: peacock, inStockAt: new Date('2026-06-01T05:00:00Z'), soldAt: new Date('2026-11-15T05:00:00Z') });
      const { tags } = await seedDraftParcel(h, 'BATCH-2026-043', 1, 9201);
      await h.pool.query('update pieces set design_id = $2 where shop_id = $1 and tag_no = $3', [h.shop.shopId, peacock, tags[0]]);
      const jhumka = await design('DS-002', 'Antique Jhumka');
      await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-9300', designId: jhumka });
    });
    afterAll(async () => {
      await h?.close();
    });
    const soldOut = async () => {
      const res = await h.call('listSoldOutDesigns', {}, { session: h.session });
      const chip = await h.call('listPieces', {}, { session: h.session });
      return { ids: (res.body.items as SoldOut[]).map((d) => d.designId), count: (chip.body.counts as { soldOut: number }).soldOut };
    };
    it('AC2: a piece of the design released into stock takes it off the list and the chip drops by one', async () => {
      expect(await soldOut()).toEqual({ ids: ['DS-001'], count: 1 });
      const res = await h.call('movePieceState', { pieceIds: ['TAG-9201'], to: 'in_stock', operation: 'parcel_release' }, { session: h.session });
      expect(res.status).toBe(200);
      expect(await outboxOf(h, 'parcel.released', 'BATCH-2026-043')).toHaveLength(1);
      expect(await soldOut()).toEqual({ ids: [], count: 0 });
    });
    it('AC4: billing the last piece in stock puts the design back under "Sold out"', async () => {
      expect((await h.call('sellPiece', { pieceId: 'TAG-9201' }, { session: h.deepak.session })).status).toBe(200);
      expect(await outboxOf(h, 'piece.billed', 'TAG-9201')).toHaveLength(1);
      expect(await soldOut()).toEqual({ ids: ['DS-001'], count: 1 });
      const card = ((await h.call('listSoldOutDesigns', {}, { session: h.session })).body.items as SoldOut[])[0];
      expect(card.lastTagNo).toBe('TAG-9201');
    });
    it('scrapping the last piece in stock makes the design sold out too', async () => {
      const res = await h.call('movePieceState', { pieceIds: ['TAG-9300'], to: 'scrapped', operation: 'scrap', reason: 'Broken clasp' }, { session: h.session });
      expect(res.status).toBe(200);
      expect(await outboxOf(h, 'piece.scrapped', 'TAG-9300')).toHaveLength(1);
      expect((await soldOut()).ids.sort()).toEqual(['DS-001', 'DS-002']);
    });
  });
});
