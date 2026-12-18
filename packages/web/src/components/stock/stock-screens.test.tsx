import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LIVE_CATALOGUE, type LiveEnvelope, type LiveTopic } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { canOpenRoute } from '../../nav';
import { queriesForEvent } from '../../query/event-query-map';
import { createQueryClient, defineQuery, type QueryClient } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { ed102Applied, historyPage } from '../../test-support/edit-items';
import { renderAs } from '../../test-support/render-as';
import { isPrototypeRoute, screenFor } from '../registry';
import { shareParams, startPieceOf } from '../marketing/catalogue-queries';
import { pieceEditHistoryQuery } from './edit-queries';
import { problemsOnQuery } from '../problems/problem-queries';
import { problem } from '../problems/problem-test-support';
import { drawerSubtitle, EditHistory, PieceDrawer, StateHistory } from './PieceDrawer';
import { PieceList, selectedLine, ShowroomStock } from './ShowroomStock';
import { FilterToggle, StockFilterPanel } from './StockFilterBar';
import {
  activeFilterCount,
  activeFilters,
  facetOptions,
  groupGrams,
  NO_FILTERS,
  pieceQuery,
  stockListInput,
  stockTotalsQuery,
  totalsLine,
} from './stock-queries';
const card = (over: Record<string, unknown> = {}) => ({
  tagNo: 'TAG-8841',
  name: 'Antique Kundan Choker',
  purity: '22K',
  style: 'Kundan',
  collection: 'Festive Bridal 2026',
  huid: '9X82K1',
  status: 'in_stock',
  version: 3,
  grossG: '48.6500',
  stoneG: '7.0600',
  pureGoldG: '41.5900',
  inStockAt: '2026-09-18T05:00:00.000Z',
  soldAt: null,
  photoFileId: null,
  ...over,
});
const COUNTS = { canSell: 42, withQc: 5, billed: 23 };
const NO_FACETS: { categories: string[]; purities: string[]; collections: string[] } = { categories: [], purities: [], collections: [] };
const piecePage = (items: unknown[], counts = COUNTS, nextCursor: string | null = null, facets = NO_FACETS) =>
  ok({ ok: true, items, nextCursor, pageSize: 24, counts, facets });
const facts = (over: Record<string, unknown> = {}) => ({
  ok: true,
  piece: {
    tagNo: 'TAG-8841',
    name: 'Antique Kundan Choker',
    kind: 'Choker',
    subType: null,
    collection: 'Festive Bridal 2026',
    style: 'Kundan',
    purity: '22K',
    huid: '9X82K1',
    grossG: '48.6500',
    stoneG: '7.0600',
    pureGoldG: '41.5900',
    stoneCount: 5,
    stones: [],
    waxG: null,
    size: '16 in adjustable dori',
    status: 'in_stock',
    version: 3,
    inStockAt: '2026-09-18T05:00:00.000Z',
    soldAt: null,
    daysInStock: 13,
    madeBy: { id: 'KG-02', name: 'Mahesh Soni' },
    parcelId: 'BATCH-2026-041',
    designId: 'DS-001',
    reorderCount: 3,
    soldBy: null,
    scrapRequest: null,
    photoFileIds: [],
    edits: [
      { field: 'grossG', before: '48.7000', after: '48.6500', askedBy: 'Rajesh Verma', at: '2026-09-20T06:00:00.000Z' },
      { field: 'huid', before: '', after: '9X82K1', askedBy: 'Deepak Rao', at: '2026-09-21T06:00:00.000Z' },
    ],
    history: [{ from: 'draft' as const, to: 'in_stock' as const, by: 'Sanjay Seth', at: '2026-09-18T05:00:00.000Z', reason: null }],
    note: null,
    stockOut: null,
    ...over,
  },
});
type Answers = Record<string, (input: unknown, callNo: number) => ReturnType<typeof ok>>;
/** A cache whose reads have answered before the screen renders; every def given is observed. */
async function cacheWith(answers: Answers, defs: ReturnType<typeof defineQuery>[]) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  for (const [op, fn] of Object.entries(answers)) fake.on(op, (input, _opts, callNo) => fn(input, callNo));
  for (const def of defs) queries.subscribe(def, () => {});
  await flush();
  return { queries, fake, clock };
}
const CAN_SELL = defineQuery({ op: 'listPieces', input: stockListInput('can_sell', '') });
const screenCache = (pages: (callNo: number) => ReturnType<typeof ok>, totals = { inStockCount: 42, pureGoldG: '1847.2000' }) =>
  cacheWith({ listPieces: (_i, n) => pages(n), readStockTotals: () => ok({ ok: true, ...totals }) }, [CAN_SELL, stockTotalsQuery]);
const event = (topic: LiveTopic, entityId: string, entityVersion: number): LiveEnvelope => ({
  seq: 1,
  name: LIVE_CATALOGUE[topic].name,
  entityType: LIVE_CATALOGUE[topic].entityType,
  entityId,
  entityVersion,
  emittedAt: '2026-10-01T18:40:00.000Z',
  audience: { channels: ['role:staff', 'role:owner'] },
});
/** What the live bridge does with an event (query/live-bridge.ts), then the coalescing window. */
async function deliver(queries: QueryClient, clock: ReturnType<typeof fakeTimers>, e: LiveEnvelope) {
  queries.invalidate(queriesForEvent(e, { userId: 'u-staff' }), { entity: { id: e.entityId, version: e.entityVersion } });
  await clock.advance(300);
  await flush();
}
const asRajesh = (node: Parameters<typeof renderAs>[2], queries: QueryClient) => renderAs('Rajesh Verma', 'staff', node, { queries });
describe('stock screen (EP-22-S3, S4, S10)', () => {
  it('S3 AC1, AC2, AC3, S10 AC1: chips with the server counts, the header total and the TAG-8841 card with no price and no held word', async () => {
    const { queries } = await screenCache(() => piecePage([card()], COUNTS, 'c1'));
    const html = asRajesh(<ShowroomStock />, queries);
    for (const text of ['Can sell · 42', 'With QC · 5', 'Billed · 23', 'Newest first']) expect(html).toContain(text);
    expect(html).not.toContain('Sold out');
    expect(html).toContain('42 pieces you can sell · 1,847.2000 g pure gold on the floor');
    for (const text of ['Antique Kundan Choker', 'TAG-8841 · 22K · Kundan', 'Pure gold', '41.5900 g', 'Gross · stones', '48.6500 g · 7.0600 g', 'In showcase']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('Search tag, HUID, name or collection');
    expect(html).toContain('Show more');
    expect(html).not.toMatch(/Held|Reserved|Value|₹|INR/);
    expect(html).not.toContain('Prototype screen');
  });
  it('S10 AC1, AC5: the owner sees the same header; grouping is done on the gram string', async () => {
    const { queries } = await screenCache(() => piecePage([card()]));
    expect(renderAs('Sanjay Seth', 'owner', <ShowroomStock />, { queries })).toContain('42 pieces you can sell · 1,847.2000 g pure gold on the floor');
    expect(groupGrams('1847.2000')).toBe('1,847.2000');
    expect(groupGrams('1234567.0001')).toBe('1,234,567.0001');
    expect(groupGrams('41.5900')).toBe('41.5900');
    expect(totalsLine(1, '41.5900')).toBe('1 piece you can sell · 41.5900 g pure gold on the floor');
  });
  it('S3: the counts come from the server answer, not the loaded page', async () => {
    const { queries } = await screenCache(() => piecePage([card()], { canSell: 4200, withQc: 0, billed: 1 }));
    const html = asRajesh(<ShowroomStock />, queries);
    expect(html).toContain('Can sell · 4200');
    expect(html).toContain('Billed · 1');
  });
  it('S4 AC5: a search with no match says so with the term; the input leaves an empty term out', async () => {
    const input = stockListInput('can_sell', ' zz ');
    expect(input).toEqual({ filter: 'can_sell', pageSize: 24, q: 'zz' });
    expect(stockListInput('billed', '   ')).toEqual({ filter: 'billed', pageSize: 24 });
    const { queries } = await cacheWith({ listPieces: () => piecePage([]) }, [defineQuery({ op: 'listPieces', input })]);
    const html = asRajesh(<PieceList input={input} term="zz" onOpen={() => {}} />, queries);
    expect(html).toContain('No piece matches &quot;zz&quot;.');
  });
  it('filters: the input carries the set filters beside the term and the stock list, and leaves unset ones out', () => {
    const set = { ...NO_FILTERS, purity: '22K', huid: 'with' };
    expect(stockListInput('can_sell', 'zz', set)).toEqual({ filter: 'can_sell', pageSize: 24, q: 'zz', purity: '22K', huid: 'with' });
    expect(stockListInput('can_sell', 'zz', NO_FILTERS)).toEqual(stockListInput('can_sell', 'zz'));
    expect(stockListInput('can_sell', '', NO_FILTERS)).toEqual({ filter: 'can_sell', pageSize: 24 });
    expect(stockListInput('billed', '', { ...NO_FILTERS, within: '7d' })).toEqual({ filter: 'billed', pageSize: 24, within: '7d' });
    expect(stockListInput('with_qc', 'a', { category: 'Ring', purity: '18K', weight: '50_100', within: '90d', huid: 'with' })).toEqual({
      filter: 'with_qc',
      pageSize: 24,
      q: 'a',
      category: 'Ring',
      purity: '18K',
      weight: '50_100',
      within: '90d',
      huid: 'with',
    });
    // A changed filter is a new input, so a new chain of pages from the first.
    expect(stockListInput('can_sell', '', set)).not.toEqual(stockListInput('can_sell', ''));
  });
  it('filters: counting the set ones, and keeping a selected value the facets lack', () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, purity: '22K', huid: 'without' })).toBe(2);
    expect(facetOptions(['18K', '22K'], '')).toEqual(['18K', '22K']);
    expect(facetOptions(['18K', '22K'], '22K')).toEqual(['18K', '22K']);
    expect(facetOptions(['18K'], '22K')).toEqual(['18K', '22K']);
    expect(facetOptions(undefined, '22K')).toEqual(['22K']);
    expect(facetOptions(undefined, '')).toEqual([]);
  });
  it('filters: the page keeps the search and stock list, adds a Filters button, and opens no panel until asked', async () => {
    const { queries } = await screenCache(() => piecePage([card()]));
    const html = asRajesh(<ShowroomStock />, queries);
    expect(html).toContain('aria-label="Stock list"');
    expect(html).toContain('aria-label="Search tag, HUID, name or collection"');
    expect(html).toMatch(/<button[^>]*id="stock-filter-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="stock-filter-panel"/);
    expect(html).not.toContain('id="stock-filter-panel"');
    expect(html).not.toContain('Clear all');
  });
  it('filters: the toggle shows how many are set, in words for a screen reader', () => {
    expect(renderAs('Rajesh Verma', 'staff', <FilterToggle count={0} open={false} onToggle={() => {}} />)).not.toContain('sr-only');
    const html = renderAs('Rajesh Verma', 'staff', <FilterToggle count={2} open onToggle={() => {}} />);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toMatch(/2<span class="sr-only"> set<\/span>/);
  });
  it('filters: the open panel labels each dropdown and offers the shop values', () => {
    const facets = { categories: ['Necklace', 'Ring'], purities: ['18K', '22K'], collections: ['Festive Bridal 2026'] };
    const html = renderAs('Rajesh Verma', 'staff', <StockFilterPanel filters={NO_FILTERS} facets={facets} open onChange={() => {}} onClear={() => {}} onClose={() => {}} />);
    expect(html).toContain('id="stock-filter-panel"');
    for (const label of ['Category', 'Purity', 'Pure gold weight', 'Added within', 'HUID']) expect(html).toMatch(new RegExp(`<label[^>]*><span[^>]*>${label}</span><select`));
    for (const text of ['Necklace', 'Ring', '18K', 'Under 5 g', '400 g and over', 'Last 30 days', 'Has HUID', 'No HUID', 'Any category']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('Done');
    expect(html).not.toContain('Clear all');
    expect(html).not.toContain('aria-label="Filters set"');
  });
  it('filters: the open panel shows the selection and Clear all once one is set; a selected value the facets lack stays an option', () => {
    const facets = { categories: ['Ring'], purities: ['18K', '22K'], collections: [] };
    const html = renderAs(
      'Rajesh Verma',
      'staff',
      <StockFilterPanel filters={{ ...NO_FILTERS, purity: '22K', within: '30d', category: 'Bangle' }} facets={facets} open onChange={() => {}} onClear={() => {}} onClose={() => {}} />,
    );
    expect(html).toContain('Clear all');
    expect(html).toMatch(/<option value="22K" selected="">22K<\/option>/);
    expect(html).toMatch(/<option value="30d" selected="">Last 30 days<\/option>/);
    expect(html).toMatch(/<option value="Bangle" selected="">Bangle<\/option>/);
  });
  it('filters: closed, the panel shows a removable tag for each one set and Clear all, and nothing when none is set', () => {
    const closed = (filters: typeof NO_FILTERS) =>
      renderAs('Rajesh Verma', 'staff', <StockFilterPanel filters={filters} facets={undefined} open={false} onChange={() => {}} onClear={() => {}} onClose={() => {}} />);
    expect(closed(NO_FILTERS)).toBe('');
    const html = closed({ ...NO_FILTERS, purity: '22K', within: '7d', huid: 'without' });
    expect(html).toContain('aria-label="Filters set"');
    for (const text of ['Purity: 22K', 'Added: Last 7 days', 'No HUID']) {
      expect(html).toContain(`aria-label="Remove filter ${text}"`);
    }
    expect(html).toContain('Clear all');
    expect(html).not.toContain('id="stock-filter-panel"');
  });
  it('filters: the tag phrases follow a fixed order and name the band, the period and the HUID choice', () => {
    expect(activeFilters(NO_FILTERS)).toEqual([]);
    expect(activeFilters({ category: 'Ring', purity: '18K', weight: '50_100', within: '90d', huid: 'with' }).map((f) => f.text)).toEqual([
      'Category: Ring',
      'Purity: 18K',
      'Pure gold: 50 to 100 g',
      'Added: Last 90 days',
      'Has HUID',
    ]);
    expect(activeFilters({ ...NO_FILTERS, within: '7d', category: 'Bangle' }).map((f) => f.key)).toEqual(['category', 'within']);
  });
  it('filters: an empty filtered list names the filters; a search term still names the term', async () => {
    const input = stockListInput('can_sell', '', { ...NO_FILTERS, purity: '22K' });
    const { queries } = await cacheWith({ listPieces: () => piecePage([]) }, [defineQuery({ op: 'listPieces', input })]);
    expect(asRajesh(<PieceList input={input} term="" filtered onOpen={() => {}} />, queries)).toContain('No piece matches these filters.');
    const withTerm = stockListInput('can_sell', 'zz', { ...NO_FILTERS, purity: '22K' });
    const cached = await cacheWith({ listPieces: () => piecePage([]) }, [defineQuery({ op: 'listPieces', input: withTerm })]);
    expect(asRajesh(<PieceList input={withTerm} term="zz" filtered onOpen={() => {}} />, cached.queries)).toContain('No piece matches &quot;zz&quot;.');
    const plain = stockListInput('can_sell', '');
    const none = await cacheWith({ listPieces: () => piecePage([]) }, [defineQuery({ op: 'listPieces', input: plain })]);
    expect(asRajesh(<PieceList input={plain} term="" onOpen={() => {}} />, none.queries)).toContain('Nothing in this list.');
  });
  it('while the first page is pending the list shows loading, not an empty sentence', () => {
    const html = renderAs('Rajesh Verma', 'staff', <ShowroomStock />);
    expect(html).toContain('Loading the showroom stock…');
    expect(html).not.toContain('Nothing in this list.');
  });
  it('S3 AC5: a karigar cannot open stock; the route is wired to the server screen, not the prototype', () => {
    expect(canOpenRoute('karigar', 'stock')).toBe(false);
    expect(canOpenRoute('staff', 'stock')).toBe(true);
    expect(screenFor('stock')).toBe(ShowroomStock);
    expect(isPrototypeRoute('stock')).toBe(false);
  });
});
describe('piece drawer (EP-22-S5, S7, S8)', () => {
  const TWO_EDITS = historyPage([ed102Applied(), ed102Applied({ editId: 'ED-090', field: 'huid', from: '', to: '9X82K1', deltaG: null, netBeforeG: null, netAfterG: null, proposedBy: { name: 'Deepak Rao' } })]);
  const drawerCache = (answer: (callNo: number) => ReturnType<typeof ok>) =>
    cacheWith({ readPiece: (_i, n) => answer(n), listPieceEditHistory: () => ok(TWO_EDITS) }, [pieceQuery('TAG-8841'), pieceEditHistoryQuery('TAG-8841')]);
  it('shows the stone slip lines and the wax under the weight breakdown', async () => {
    const stones = [
      { typeId: 'INC-001', type: 'Stones', label: 'Stones', weightG: '4.1000' },
      { typeId: 'INC-011', type: 'Real ruby', label: 'Real ruby', weightG: '1.7100' },
    ];
    const { queries } = await drawerCache(() => ok(facts({ stones, waxG: '1.2500' })));
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    for (const text of ['Stone weight (total of the slip)', 'Stones on this piece', 'Real ruby', '1.7100 g', 'Wax', '1.2500 g', 'minus 7.0600 g of stones, pearls and lac and wax']) {
      expect(html).toContain(text);
    }
  });
  it('keeps the one lump stone figure for a piece tagged without a slip', async () => {
    const { queries } = await drawerCache(() => ok(facts()));
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toContain('Stones, pearls, lac');
    expect(html).not.toContain('Stones on this piece');
  });
  it('the subtitle shows the kind and the sub-type when the piece has one, and the old line when it has none', async () => {
    const { queries } = await drawerCache(() => ok(facts({ subType: 'Light' })));
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries)).toContain('Festive Bridal 2026 · Choker · Light · 16 in adjustable dori');
    const none = await drawerCache(() => ok(facts()));
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, none.queries)).toContain('Festive Bridal 2026 · 16 in adjustable dori');
    expect(drawerSubtitle({ collection: null, style: null, kind: 'Nakas', subType: 'Exclusive', size: null })).toBe('Nakas · Exclusive');
    expect(drawerSubtitle({ collection: null, style: null, kind: 'Nakas', subType: null, size: '7' })).toBe('Nakas · 7');
  });
  it('S5 AC1, AC2, AC3: the pure gold first, the facts, the reorder count and the edit count; Edit tag (EP-25), Add to a sale (EP-26) and Share (EP-34), and no value', async () => {
    const { queries } = await drawerCache(() => ok(facts()));
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    for (const text of [
      'Pure gold in this piece',
      '41.5900 g',
      '48.6500 g on the scale, minus 7.0600 g of stones, pearls and lac',
      'In showcase · 13 days old',
      'Festive Bridal 2026 · 16 in adjustable dori',
      'BIS hallmark',
      '9X82K1',
      'Mahesh Soni (KG-02)',
      'BATCH-2026-041',
      'Days in stock',
      '13 days',
      'Reordered before',
      '3 times',
      'Edit history · 2 entries',
      'State history · 1 move',
      'Description and photos',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('>Edit tag</button>');
    expect(html).toContain('>Share</button>');
    expect(html).not.toMatch(/Value|₹/);
  });
  it('EP-34-S13 AC5: an in-stock piece offers "Share" to staff and owner, which opens catalogue with the tag and mode one; a billed piece, a stopped piece and a karigar do not get it', async () => {
    const { queries } = await drawerCache(() => ok(facts()));
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries)).toMatch(/<button[^>]*>Share<\/button>/);
    expect(renderAs('Sanjay Seth', 'owner', <PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, { queries })).toContain('>Share</button>');
    expect(shareParams('TAG-8841')).toEqual({ pieceId: 'TAG-8841', mode: 'one' });
    expect(startPieceOf(shareParams('TAG-8841'))).toBe('TAG-8841');
    expect(startPieceOf(undefined)).toBeNull();
    for (const status of ['billed', 'stopped', 'scrapped']) {
      const closed = await drawerCache(() => ok(facts({ status })));
      expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, closed.queries), status).not.toContain('>Share</button>');
    }
    const karigar = renderAs('Vijay Kumar', 'karigar', <PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, { queries });
    expect(karigar).not.toContain('>Share</button>');
  });
  it('EP-26-S4 AC4, S10 AC2: an in-stock piece offers "Add to a sale", which opens stock-out with the tag', async () => {
    const { queries } = await drawerCache(() => ok(facts()));
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toContain('Add to a sale');
    expect(html).not.toContain('Billed · locked');
  });
  it('S5 AC3: each edit shows the old and new value, who asked and the decision; the state history names each move', () => {
    const { history } = facts().piece;
    const html = renderAs('Rajesh Verma', 'staff', <EditHistory page={TWO_EDITS} />);
    expect(html).toContain('Gross 48.6500 → 48.6100 g · Rajesh Verma · Applied by Sanjay Seth');
    expect(html).toContain('ED-102 · 1 Oct 2026, 11:30 IST');
    expect(html).toContain('HUID empty → 9X82K1 · Deepak Rao');
    const moves = renderAs('Rajesh Verma', 'staff', <StateHistory history={history} />);
    expect(moves).toContain('Draft → In showcase');
    expect(moves).toContain('Sanjay Seth · 18 Sep 2026, 10:30 IST');
  });
  it('S5 AC5, S7 AC2: a piece billed a moment ago reads "Billed · locked" and "Sold by Deepak Rao just now"', async () => {
    // The session's server time is 2026-10-01T18:40:00Z (render-as.tsx).
    const billed = facts({ status: 'billed', soldAt: '2026-10-01T18:39:40.000Z', soldBy: 'Deepak Rao', daysInStock: 13 });
    const { queries } = await drawerCache(() => ok(billed));
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toContain('Billed · locked');
    expect(html).toContain('Sold by Deepak Rao just now');
    expect(html).toContain('Sale date 2 Oct 2026, 00:09 IST');
    expect(html).not.toMatch(/Add to a sale|Edit tag|In showcase/);
  });
  it('EP-26-S10 AC2: a billed piece shows "Billed · locked" and its tax invoice number, and no "Add to a sale"', async () => {
    const billed = facts({ status: 'billed', soldAt: '2026-09-25T06:00:00.000Z', soldBy: 'Deepak Rao', stockOut: { id: 'SO-109', invoiceNo: 'INV-2026-0855' } });
    const { queries } = await drawerCache(() => ok(billed));
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toContain('Billed · locked');
    expect(html).toContain('Tax invoice INV-2026-0855.');
    expect(html).not.toMatch(/Add to a sale|Edit tag/);
  });
  it('a billed piece with no stock-out record shows no invoice line', async () => {
    const { queries } = await drawerCache(() => ok(facts({ status: 'billed', soldAt: '2026-09-25T06:00:00.000Z' })));
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries)).not.toContain('Tax invoice');
  });
  it('S5 AC5: a piece billed earlier gives the shop time of the sale', async () => {
    const billed = facts({ status: 'billed', soldAt: '2026-09-25T06:00:00.000Z', soldBy: 'Deepak Rao' });
    const { queries } = await drawerCache(() => ok(billed));
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries)).toContain('Sold by Deepak Rao on 25 Sep 2026, 11:30 IST');
  });
  it('EP-24-S4, S7 AC4: the drawer offers "Stop the line" on a piece in stock, not on a billed or scrapped one', async () => {
    const live = await drawerCache(() => ok(facts()));
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, live.queries)).toMatch(/<button[^>]*>.*Stop the line<\/button>/);
    for (const status of ['billed', 'scrapped']) {
      const closed = await drawerCache(() => ok(facts({ status })));
      expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, closed.queries), status).not.toContain('Stop the line');
    }
  });
  it('EP-24-S4 AC1, S9: a stopped piece shows its problem; only the owner gets the clear button', async () => {
    const { queries } = await cacheWith(
      {
        readPiece: () => ok(facts({ status: 'stopped' })),
        readProblemsOn: () => ok({ ok: true, problems: [problem({ targetKind: 'piece', targetId: 'TAG-8841', title: 'Rajesh Verma stopped TAG-8841' })] }),
      },
      [pieceQuery('TAG-8841'), problemsOnQuery('piece', 'TAG-8841')],
    );
    const staff = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(staff).toContain('Stopped: Two kemp stones are loose.');
    expect(staff).not.toContain('Clear it and start again');
    expect(renderAs('Sanjay Seth', 'owner', <PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, { queries })).toContain('Clear it and start again');
  });
  it('S8 AC3: a stopped piece shows the stopped colour and that only the owner can clear it', async () => {
    const { queries } = await drawerCache(() => ok(facts({ status: 'stopped' })));
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toContain('This piece is stopped. Only the owner can start it again.');
    expect(html).toContain('bg-stop-soft');
    expect(html).not.toContain('Add to a sale');
  });
});
describe('live stock (EP-22-S7, EP-07-S2 AC5, S11 AC4)', () => {
  it('S7 AC1, EP-07-S11 AC4: "Piece billed" refetches the list; TAG-8841 leaves Can sell and the counts move, with no reload', async () => {
    const pages = (n: number) =>
      n === 1 ? piecePage([card(), card({ tagNo: 'TAG-8802', name: 'Floral Polki Bangles' })]) : piecePage([card({ tagNo: 'TAG-8802', name: 'Floral Polki Bangles' })], { ...COUNTS, canSell: 41, billed: 24 });
    const { queries, clock, fake } = await screenCache(pages);
    expect(asRajesh(<ShowroomStock />, queries)).toContain('TAG-8841 · 22K');
    await deliver(queries, clock, event('piece.billed', 'TAG-8841', 4));
    const html = asRajesh(<ShowroomStock />, queries);
    expect(fake.callsOf('listPieces')).toHaveLength(2);
    expect(html).not.toContain('TAG-8841');
    expect(html).toContain('Can sell · 41');
    expect(html).toContain('Billed · 24');
  });
  it('S10 AC2: the header total drops when the totals are refetched after the event', async () => {
    const totals = [
      { inStockCount: 42, pureGoldG: '1847.2000' },
      { inStockCount: 41, pureGoldG: '1805.6100' },
    ];
    const { queries, clock } = await cacheWith(
      { listPieces: () => piecePage([card()]), readStockTotals: (_i, n) => ok({ ok: true, ...totals[Math.min(n, 2) - 1] }) },
      [CAN_SELL, stockTotalsQuery],
    );
    await deliver(queries, clock, event('piece.billed', 'TAG-8841', 4));
    expect(asRajesh(<ShowroomStock />, queries)).toContain('41 pieces you can sell · 1,805.6100 g pure gold on the floor');
  });
  it('EP-07-S2 AC5: after "Edit applied" the open drawer shows 48.6100 g from the refetched piece, never from the event', async () => {
    const { queries, clock, fake } = await cacheWith(
      { readPiece: (_i, n) => ok(n === 1 ? facts() : facts({ version: 4, grossG: '48.6100', pureGoldG: '41.5500' })) },
      [pieceQuery('TAG-8841')],
    );
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries)).toContain('48.6500 g on the scale');
    await deliver(queries, clock, event('edit.applied', 'TAG-8841', 4));
    expect(fake.callsOf('readPiece')).toHaveLength(2);
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toContain('48.6100 g on the scale, minus 7.0600 g');
    expect(html).toContain('41.5500 g');
  });
  it('S7 AC2: the open drawer turns to "Billed · locked" when "Piece billed" arrives', async () => {
    const { queries, clock } = await cacheWith(
      { readPiece: (_i, n) => ok(n === 1 ? facts() : facts({ version: 4, status: 'billed', soldAt: '2026-10-01T18:39:50.000Z', soldBy: 'Deepak Rao' })) },
      [pieceQuery('TAG-8841')],
    );
    await deliver(queries, clock, event('piece.billed', 'TAG-8841', 4));
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toContain('Billed · locked');
    expect(html).toContain('Sold by Deepak Rao just now');
  });
  it('S7 AC5: a late event or answer with a lower piece version never overwrites the newer piece', async () => {
    const { queries, clock, fake } = await cacheWith(
      { readPiece: (_i, n) => ok(n === 1 ? facts({ version: 5, grossG: '48.6100' }) : facts({ version: 3, grossG: '48.9999' })) },
      [pieceQuery('TAG-8841')],
    );
    // An event for a version the drawer already holds sends no request.
    await deliver(queries, clock, event('edit.applied', 'TAG-8841', 4));
    expect(fake.callsOf('readPiece')).toHaveLength(1);
    // An answer older than the one held is dropped.
    await queries.refetch(pieceQuery('TAG-8841'));
    expect(fake.callsOf('readPiece')).toHaveLength(2);
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries)).toContain('48.6100 g on the scale');
  });
});
describe('print the tag (EP-36-S8, S9)', () => {
  const drawerOf = (status: string) => cacheWith({ readPiece: () => ok(facts({ status })), listPieceEditHistory: () => ok(historyPage([])) }, [pieceQuery('TAG-8841'), pieceEditHistoryQuery('TAG-8841')]);
  it('the drawer offers "Print tag" for an in-stock and a billed piece, to staff and owner', async () => {
    for (const status of ['in_stock', 'billed']) {
      const { queries } = await drawerOf(status);
      expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries), status).toContain('Print tag');
      expect(renderAs('Sanjay Seth', 'owner', <PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, { queries }), status).toContain('Print tag');
    }
  });
  it('the drawer shows no "Print tag" to a karigar, and no sentence about a finished print before anything is sent', async () => {
    const { queries } = await drawerOf('in_stock');
    const html = renderAs('Vijay Kumar', 'karigar', <PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, { queries });
    expect(html).not.toContain('Print tag');
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries)).not.toContain('Sent to the print dialog');
  });
  describe('the stock list selection', () => {
    const input = stockListInput('can_sell', '');
    const two = () => piecePage([card(), card({ tagNo: 'TAG-8842', name: 'Temple Haram' })]);
    const list = (selection?: Parameters<typeof PieceList>[0]['selection']) => <PieceList input={input} term="" onOpen={() => {}} selection={selection} />;
    it('shows one labelled checkbox per card, checked for a picked tag', async () => {
      const { queries } = await cacheWith({ listPieces: () => two() }, [CAN_SELL]);
      const html = asRajesh(list({ picked: new Set(['TAG-8842']), onToggle: () => {} }), queries);
      expect(html.match(/type="checkbox"/g)).toHaveLength(2);
      expect(html).toContain('aria-label="Select TAG-8841 for printing"');
      expect(html).toContain('aria-label="Select TAG-8842 for printing"');
      const boxes = html.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];
      expect(boxes.filter((b) => b.includes('checked=""'))).toHaveLength(1);
      expect(boxes.find((b) => b.includes('TAG-8842'))).toContain('checked=""');
    });
    it('shows no checkbox without a selection, and never nests one inside the card button', async () => {
      const { queries } = await cacheWith({ listPieces: () => two() }, [CAN_SELL]);
      expect(asRajesh(list(), queries)).not.toContain('type="checkbox"');
      const html = asRajesh(list({ picked: new Set(), onToggle: () => {} }), queries);
      for (const button of html.match(/<button[\s\S]*?<\/button>/g) ?? []) expect(button).not.toContain('<input');
    });
    it('names how many cards are selected', () => {
      expect(selectedLine(1)).toBe('1 selected');
      expect(selectedLine(3)).toBe('3 selected');
    });
    it('the screen shows no print row until a card is ticked', async () => {
      const { queries } = await screenCache(() => two());
      const html = asRajesh(<ShowroomStock />, queries);
      expect(html).toContain('Select TAG-8841 for printing');
      expect(html).not.toContain('Print Selected Tags');
      expect(renderAs('Vijay Kumar', 'karigar', <ShowroomStock />, { queries })).not.toContain('for printing');
    });
  });
  it('no print source file calls an action or touches a piece status', () => {
    const dir = fileURLToPath(new URL('./print/', import.meta.url));
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
    expect(files).toContain('PrintTagButton.tsx');
    for (const f of files) {
      const source = readFileSync(`${dir}${f}`, 'utf8');
      for (const word of ['useAction', 'defineAction', 'saveTag']) expect(source, `${f} ${word}`).not.toContain(word);
    }
  });
});
