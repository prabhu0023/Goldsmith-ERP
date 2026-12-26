import { LIVE_CATALOGUE, type LiveEnvelope, PIECE_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { canOpenRoute } from '../../nav';
import { createActionController } from '../../query/action-controller';
import { queriesForEvent } from '../../query/event-query-map';
import { createQueryClient, type QueryClient } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { isPrototypeRoute, screenFor } from '../registry';
import { approvedEstimatesQuery, estimateQuery } from '../estimates/estimate-queries';
import { APPROVED, record as estimateRecord, row as estimateRow } from '../estimates/estimate-test-support';
import { RecentStockOuts, StockOut, StockOutRecordView } from './StockOut';
import { saleInput, saleLeadQuery, tagsParam } from './stock-out-queries';
import {
  checkTag,
  doneLine,
  footerLine,
  NOT_FOUND_LINE,
  notInStockLine,
  normalizeTag,
  recentStockOutsQuery,
  sellerLabel,
  sellersQuery,
  soldElsewhereLine,
  stockOutAction,
  stockOutQuery,
  sumPureGold,
} from './stock-out-queries';
import { pieceQuery } from './stock-queries';
const piece = (over: Record<string, unknown> = {}) => ({
  ok: true,
  piece: {
    tagNo: 'TAG-8841',
    name: 'Antique Kundan Choker',
    kind: 'Choker',
    collection: null,
    style: 'Kundan',
    purity: '22K',
    huid: '9X82K1',
    grossG: '48.6500',
    stoneG: '7.0600',
    pureGoldG: '41.5900',
    stoneCount: 5,
    size: null,
    status: 'in_stock',
    version: 3,
    inStockAt: '2026-09-18T05:00:00.000Z',
    soldAt: null,
    daysInStock: 13,
    madeBy: null,
    parcelId: null,
    designId: null,
    reorderCount: null,
    soldBy: null,
    scrapRequest: null,
    photoFileIds: [],
    edits: [],
    history: [],
    note: null,
    stockOut: null,
    ...over,
  },
});
const TAG_9040 = { tagNo: 'TAG-9040', name: 'Floral Polki Bangles', huid: '4B71C9', grossG: '13.2000', stoneG: '0.6000', pureGoldG: '12.6000', version: 2 };
const SELLERS = [
  { userId: 'u-staff', name: 'Rajesh Verma', role: 'staff' },
  { userId: 'u-deepak', name: 'Deepak Rao', role: 'staff' },
  { userId: 'u-owner', name: 'Sanjay Seth', role: 'owner' },
];
const RECORD = {
  id: 'SO-109',
  at: '2026-10-01T18:39:40.000Z',
  seller: { userId: 'u-deepak', name: 'Deepak Rao' },
  actor: { userId: 'u-staff', name: 'Rajesh Verma' },
  reference: 'REF-2026-1182',
  invoiceNo: 'INV-2026-0855',
  pieceCount: 2,
  pureGoldG: '54.1900',
  leadId: null,
  customerId: null,
  estimateId: null,
  pieces: [
    { tagNo: 'TAG-8841', name: 'Antique Kundan Choker', purity: '22K', huid: '9X82K1', pureGoldG: '41.5900' },
    { tagNo: 'TAG-9040', name: 'Floral Polki Bangles', purity: '22K', huid: '4B71C9', pureGoldG: '12.6000' },
  ],
};
const CARD = { id: 'SO-109', at: RECORD.at, sellerName: 'Deepak Rao', actorName: 'Rajesh Verma', reference: 'REF-2026-1182', invoiceNo: 'INV-2026-0855', pieceCount: 2, pureGoldG: '54.1900', leadId: null, customerId: null };
/** `callNo` counts the reads of that tag. */
type Answer = (callNo: number) => ReturnType<typeof ok>;
/** A cache whose reads have answered before the screen renders; every tag on the list is observed. */
async function cacheWith(tags: readonly string[], answers: Record<string, Answer> = {}) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  const reads = new Map<string, number>();
  fake.on('readPiece', (input) => {
    const tagNo = (input as { tagNo: string }).tagNo;
    const n = (reads.get(tagNo) ?? 0) + 1;
    reads.set(tagNo, n);
    return (answers[tagNo] ?? (() => ok(tagNo === 'TAG-9040' ? piece(TAG_9040) : piece())))(n);
  });
  fake.on('listSellers', () => ok({ ok: true, items: SELLERS, nextCursor: null, pageSize: 200 }));
  fake.on('listStockOuts', () => ok({ ok: true, items: [CARD], nextCursor: null, pageSize: 4 }));
  for (const def of [...tags.map(pieceQuery), sellersQuery, recentStockOutsQuery]) queries.subscribe(def, () => {});
  await flush();
  return { queries, fake, clock };
}
const screen = (tags: readonly string[], queries: QueryClient) => renderAs('Rajesh Verma', 'staff', <StockOut initialTags={tags} />, { queries });
const event = (entityId: string): LiveEnvelope => ({
  seq: 1,
  name: LIVE_CATALOGUE['piece.billed'].name,
  entityType: LIVE_CATALOGUE['piece.billed'].entityType,
  entityId,
  entityVersion: 9,
  emittedAt: '2026-10-01T18:40:00.000Z',
  audience: { channels: ['role:staff', 'role:owner'] },
});
async function deliver(queries: QueryClient, clock: ReturnType<typeof fakeTimers>, e: LiveEnvelope) {
  queries.invalidate(queriesForEvent(e, { userId: 'u-staff' }), { entity: { id: e.entityId, version: e.entityVersion } });
  await clock.advance(300);
  await flush();
}
const BILLED_BY_DEEPAK = piece({ ...TAG_9040, status: 'billed', version: 4, soldAt: '2026-10-01T18:39:50.000Z', soldBy: 'Deepak Rao' });
describe('stock-out screen for staff outside the finance team', () => {
  it('shows the finance sentence and no form', () => {
    const html = renderAs('Rajesh Verma', 'staff', <StockOut />, { teams: ['sales'] });
    expect(html).toContain('Only the finance team or the owner can take pieces out of stock.');
    expect(html).not.toContain('Take them out of stock');
    expect(renderAs('Rajesh Verma', 'staff', <StockOut />, { teams: [] })).toContain('Only the finance team');
  });
});
describe('stock-out screen is wired to the server (EP-26)', () => {
  it('the route opens the wired screen, not the prototype; a karigar cannot open it', () => {
    expect(screenFor('stock-out')).toBe(StockOut);
    expect(isPrototypeRoute('stock-out')).toBe(false);
    expect(canOpenRoute('staff', 'stock-out')).toBe(true);
    expect(canOpenRoute('karigar', 'stock-out')).toBe(false);
  });
});
describe('the draft list (EP-26-S4, S5)', () => {
  it('S4 AC1, S5 AC1, AC2, AC3: two pieces show their rows, 54.1900 g pure gold, the footer and no amount', async () => {
    const { queries } = await cacheWith(['TAG-8841', 'TAG-9040']);
    const html = screen(['TAG-8841', 'TAG-9040'], queries);
    for (const text of ['What is leaving the showcase', 'Antique Kundan Choker', 'TAG-8841', '22K', '9X82K1', '41.5900 g', 'Floral Polki Bangles', 'TAG-9040', '12.6000 g']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('Leaving the floor');
    expect(html).toContain('54.1900 g');
    expect(html).toContain('pure gold · 2 pieces');
    expect(html).toContain('2 pieces · 54.1900 g pure gold · sold by Rajesh');
    expect(html).toContain('Take them out of stock');
    expect(html).toContain('This locks the pieces for good');
    expect(html).toContain('Once out, their weights freeze. No edit, not even by the owner.');
    expect(html).toContain('A reference only. This app does not hold the amount.');
    expect(html).not.toMatch(/₹|INR|Total value|name="amount"|Amount/);
  });
  it('S5 AC5: with one piece left the total reads 41.5900 g and "1 piece"', async () => {
    const { queries } = await cacheWith(['TAG-8841']);
    const html = screen(['TAG-8841'], queries);
    expect(html).toContain('41.5900 g');
    expect(html).toContain('pure gold · 1 piece');
    expect(html).not.toContain('Floral Polki Bangles');
    expect(html).not.toContain('54.1900');
  });
  it('S4: with no piece on the list the total is zero and "Take them out of stock" is disabled', async () => {
    const { queries } = await cacheWith([]);
    const html = screen([], queries);
    expect(html).toContain('Nothing yet. Scan a tag or type it below.');
    expect(html).toContain('0.0000 g');
    expect(html).toContain('pure gold · 0 pieces');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Take them out of stock/);
  });
  it('S5: the total is an integer sum of stored units, never a float', () => {
    expect(sumPureGold(['41.5900', '12.6000'])).toBe('54.1900');
    expect(sumPureGold(['0.1000', '0.2000'])).toBe('0.3000');
    expect(sumPureGold(['1234567.0001', '0.0001'])).toBe('1234567.0002');
    expect(sumPureGold([])).toBe('0.0000');
    expect(sumPureGold(['41.59'])).toBe('41.5900');
    expect(sumPureGold(['41.5.9'])).toBeNull();
  });
  it('S5 AC2: the footer names the first name of the seller and the invoice once typed', () => {
    expect(footerLine({ count: 2, pureGoldG: '54.1900', sellerName: 'Rajesh Verma', invoiceNo: 'INV-2026-0855' })).toBe(
      '2 pieces · 54.1900 g pure gold · sold by Rajesh · INV-2026-0855',
    );
    expect(footerLine({ count: 2, pureGoldG: '54.1900', sellerName: 'Deepak Rao', invoiceNo: ' INV-2026-0855 ' })).toBe(
      '2 pieces · 54.1900 g pure gold · sold by Deepak · INV-2026-0855',
    );
    expect(footerLine({ count: 1, pureGoldG: '41.5900', sellerName: 'Rajesh Verma', invoiceNo: '  ' })).toBe('1 piece · 41.5900 g pure gold · sold by Rajesh');
  });
});
describe('adding a tag (EP-26-S4)', () => {
  it('a typed tag is trimmed and upper-cased', () => {
    expect(normalizeTag('  tag-8841 ')).toBe('TAG-8841');
  });
  it('a scan of the barcode (digits only, MMYYNNNN) is read as the full tag, and the full tag as itself', () => {
    expect(normalizeTag('05260001\n')).toBe('TAG-0526-0001');
    expect(normalizeTag('TAG-0526-0001')).toBe('TAG-0526-0001');
    expect(normalizeTag(' tag-0526-0001 ')).toBe('TAG-0526-0001');
    // A tag with no digits-only form is looked up as typed.
    expect(normalizeTag('TAG-9404')).toBe('TAG-9404');
    expect(normalizeTag('9404')).toBe('9404');
  });
  async function lookup(typed: string, answer: ReturnType<typeof ok> | ReturnType<typeof fail>) {
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    fake.on('readPiece', () => answer);
    const def = pieceQuery(normalizeTag(typed));
    await queries.refetch(def);
    return checkTag(queries.getSnapshot(def));
  }
  it('AC1: an in-stock piece is added under the tag the server holds', async () => {
    expect(await lookup('tag-8841', ok(piece()))).toEqual({ ok: true, tagNo: 'TAG-8841' });
  });
  it('a scanned 8-digit barcode asks the server for the full tag and is added under it', async () => {
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    const asked: unknown[] = [];
    fake.on('readPiece', (input) => {
      asked.push(input);
      return ok(piece({ tagNo: 'TAG-0526-0001' }));
    });
    const def = pieceQuery(normalizeTag('05260001'));
    await queries.refetch(def);
    expect(asked).toEqual([{ tagNo: 'TAG-0526-0001' }]);
    expect(checkTag(queries.getSnapshot(def))).toEqual({ ok: true, tagNo: 'TAG-0526-0001' });
  });
  it('AC3: a billed piece is not added and the line reads "TAG-7914 is not in stock."; a draft piece too', async () => {
    expect(await lookup('TAG-7914', ok(piece({ tagNo: 'TAG-7914', status: 'billed' })))).toEqual({ ok: false, line: 'TAG-7914 is not in stock.' });
    expect(await lookup('TAG-7915', ok(piece({ tagNo: 'TAG-7915', status: 'draft' })))).toEqual({ ok: false, line: notInStockLine('TAG-7915') });
  });
  it('AC3: a tag that does not exist reads "No piece with that tag."', async () => {
    expect(NOT_FOUND_LINE).toBe('No piece with that tag.');
    expect(await lookup('TAG-0000', fail('not_found', 'Piece TAG-0000 was not found.'))).toEqual({ ok: false, line: 'No piece with that tag.' });
  });
  it('another refusal shows the server sentence', async () => {
    expect(await lookup('TAG-1', fail('forbidden', 'You cannot do that.'))).toEqual({ ok: false, line: 'You cannot do that.' });
  });
  it('AC4: a tag that cannot be read yet is reading, and one that is not found shows its line with a dismiss button', async () => {
    const { queries } = await cacheWith(['TAG-0000'], { 'TAG-0000': () => fail('not_found', 'Piece TAG-0000 was not found.') as never });
    const html = screen(['TAG-0000'], queries);
    expect(html).toContain('No piece with that tag.');
    expect(html).toContain('aria-label="Dismiss TAG-0000"');
    expect(html).not.toContain('Nothing yet.');
  });
  it('each row has a Remove button naming its tag', async () => {
    const { queries } = await cacheWith(['TAG-8841', 'TAG-9040']);
    const html = screen(['TAG-8841', 'TAG-9040'], queries);
    expect(html).toContain('aria-label="Remove TAG-8841"');
    expect(html).toContain('aria-label="Remove TAG-9040"');
  });
});
describe('who sold it (EP-26-S6)', () => {
  it('AC1: the signed-in person is picked, shown as "RV · Rajesh Verma", with the count line', async () => {
    const { queries } = await cacheWith(['TAG-8841']);
    const html = screen(['TAG-8841'], queries);
    expect(html).toContain('Who sold it');
    expect(html).toContain('Goes to their count, for later gamification.');
    expect(html).toMatch(/<option value="u-staff" selected[^>]*>RV · Rajesh Verma<\/option>/);
    expect(html).toContain('DR · Deepak Rao');
    expect(html).toContain('SS · Sanjay Seth');
    expect(sellerLabel('Rajesh Verma')).toBe('RV · Rajesh Verma');
  });
  it('AC2: a picked seller goes in the request and the footer names them; the request has no amount', async () => {
    const fake = fakeApi();
    fake.on('stockOut', () => ok({ ok: true, id: 'SO-109' }));
    const controller = createActionController({ def: stockOutAction, api: fake.api, newKey: () => 'k1' });
    const input = { tagNos: ['TAG-8841', 'TAG-9040'], sellerId: 'u-deepak', reference: 'REF-2026-1182', invoiceNo: 'INV-2026-0855' };
    expect((await controller.run(input)).ok).toBe(true);
    expect(fake.callsOf('stockOut')[0]?.input).toEqual(input);
    expect(Object.keys(fake.callsOf('stockOut')[0]?.input as object).sort()).toEqual(['invoiceNo', 'reference', 'sellerId', 'tagNos']);
    expect(footerLine({ count: 2, pureGoldG: '54.1900', sellerName: 'Deepak Rao', invoiceNo: input.invoiceNo })).toContain('sold by Deepak');
  });
});
describe('taking them out (EP-26-S7)', () => {
  it('AC1: after the sale the sale reads refresh: the recent list, today, totals, pieces and badges', () => {
    const refs = stockOutAction.affects?.({ tagNos: [], reference: '', invoiceNo: '' }, undefined) ?? [];
    expect(refs.map((r) => r.op).sort()).toEqual(['listPieces', 'listStockOuts', 'readRailBadges', 'readStockOutToday', 'readStockTotals']);
  });
  it('EP-30: a sale for a lead also refreshes its routing, the matches, the lead, the lead list and the customers', () => {
    const refs = stockOutAction.affects?.({ tagNos: [], reference: '', invoiceNo: '', leadId: 'LD-2026-208', customerId: 'CU-009' }, undefined) ?? [];
    expect(refs.map((r) => r.op).sort()).toEqual([
      'listCustomers',
      'listLeadLineMatches',
      'listLeads',
      'listPieces',
      'listStockOuts',
      'readLead',
      'readLeadRouting',
      'readRailBadges',
      'readStockOutToday',
      'readStockTotals',
    ]);
  });
  it('AC1: the done line reads the saved record: pieces, pure gold and the tax invoice', () => {
    expect(doneLine(RECORD)).toBe('Done. 2 pieces · 54.1900 g pure gold are out and locked. Tax invoice INV-2026-0855.');
    expect(doneLine({ ...RECORD, pieceCount: 1, pureGoldG: '41.5900' })).toBe('Done. 1 piece · 41.5900 g pure gold are out and locked. Tax invoice INV-2026-0855.');
    expect(stockOutQuery(null).enabled).toBe(false);
    expect(stockOutQuery('SO-109').enabled).toBe(true);
  });
  it('AC1: the new record is at the top of the recent list', async () => {
    const { queries } = await cacheWith([]);
    const html = screen([], queries);
    expect(html).toContain('Recently recorded');
    expect(html).toContain('2 pieces · <span class="font-mono">INV-2026-0855</span>');
    expect(html).toContain('Deepak Rao · <span class="font-mono">REF-2026-1182</span>');
  });
  it('AC5: after a lost connection "Try again" resends the same input with the same key, so one sale is stored', async () => {
    const fake = fakeApi();
    const answers = [networkFail(), ok({ ok: true, id: 'SO-109' })];
    fake.on('stockOut', () => answers.shift() as never);
    let n = 0;
    const controller = createActionController({ def: stockOutAction, api: fake.api, newKey: () => `key-${++n}` });
    const input = { tagNos: ['TAG-8841', 'TAG-9040'], sellerId: 'u-staff', reference: 'REF-2026-1182', invoiceNo: 'INV-2026-0855' };
    expect(await controller.run(input)).toMatchObject({ ok: false, network: true });
    expect(controller.getSnapshot().maybeNotSaved).toBe(true);
    expect(await controller.retry()).toMatchObject({ ok: true, data: { id: 'SO-109' } });
    const [first, second] = fake.callsOf('stockOut');
    expect(first?.opts?.idempotencyKey).toBe('key-1');
    expect(second?.opts?.idempotencyKey).toBe('key-1');
    expect(second?.input).toEqual(input);
  });
});
describe('a refusal and a piece taken by someone else (EP-26-S3 AC3, S11)', () => {
  it('S3 AC3: the refusal sentence is shown and the typed reference and invoice are sent again unchanged', async () => {
    const fake = fakeApi();
    const sentence = PIECE_MESSAGES.alreadyTaken('TAG-9040');
    fake.on('stockOut', () => fail('rule_refused', sentence));
    const controller = createActionController({ def: stockOutAction, api: fake.api, newKey: () => 'k' });
    const input = { tagNos: ['TAG-8841', 'TAG-9040'], sellerId: 'u-staff', reference: 'REF-2026-1182', invoiceNo: 'INV-2026-0855' };
    expect(await controller.run(input)).toMatchObject({ ok: false, code: 'rule_refused', message: sentence });
    expect(controller.getSnapshot().refusal?.message).toBe(sentence);
    // The screen keeps its own text and sends it again; a refusal changes nothing it holds.
    await controller.run(input);
    expect(fake.callsOf('stockOut')[1]?.input).toEqual(input);
  });
  it('S3 AC3: after the refusal the rows are read again; the taken piece drops out and the total recalculates', async () => {
    const { queries } = await cacheWith(['TAG-8841', 'TAG-9040'], { 'TAG-9040': (n) => (n === 1 ? ok(piece(TAG_9040)) : ok(BILLED_BY_DEEPAK)) });
    expect(screen(['TAG-8841', 'TAG-9040'], queries)).toContain('54.1900 g');
    await Promise.all(['TAG-8841', 'TAG-9040'].map((t) => queries.refetch(pieceQuery(t))));
    const html = screen(['TAG-8841', 'TAG-9040'], queries);
    expect(html).not.toContain('Floral Polki Bangles');
    expect(html).toContain('TAG-9040 was sold by Deepak Rao just now.');
    expect(html).toContain('pure gold · 1 piece');
    expect(html).toContain('41.5900 g');
  });
  it('S11 AC2: a "Piece billed" event for a listed tag removes its row, shows who sold it and recalculates the total', async () => {
    const { queries, clock, fake } = await cacheWith(['TAG-8841', 'TAG-9040'], { 'TAG-8841': (n) => (n === 1 ? ok(piece()) : ok(piece({ status: 'billed', version: 4, soldAt: '2026-10-01T18:39:50.000Z', soldBy: 'Rajesh Verma' }))) });
    expect(screen(['TAG-8841', 'TAG-9040'], queries)).toContain('54.1900 g');
    await deliver(queries, clock, event('TAG-8841'));
    expect(fake.callsOf('readPiece').filter((c) => (c.input as { tagNo: string }).tagNo === 'TAG-8841')).toHaveLength(2);
    const html = screen(['TAG-8841', 'TAG-9040'], queries);
    expect(html).toContain('TAG-8841 was sold by Rajesh Verma just now.');
    expect(html).not.toContain('Antique Kundan Choker');
    expect(html).toContain('12.6000 g');
    expect(html).toContain('pure gold · 1 piece');
    expect(html).not.toContain('54.1900');
  });
  it('S11 AC3: after a reconnect every row is read again and the sold piece is gone', async () => {
    const { queries } = await cacheWith(['TAG-8841'], { 'TAG-8841': (n) => (n === 1 ? ok(piece()) : ok(piece({ status: 'billed', version: 4, soldAt: '2026-10-01T18:39:50.000Z', soldBy: 'Rajesh Verma' }))) });
    await queries.refetchAllObserved();
    await flush();
    const html = screen(['TAG-8841'], queries);
    expect(html).toContain('TAG-8841 was sold by Rajesh Verma just now.');
    expect(html).toContain('pure gold · 0 pieces');
  });
  it('the sold line reads the shop time once it is older than a minute, and drops the name when none is known', () => {
    const base = { tagNo: 'TAG-8841', soldBy: 'Rajesh Verma', soldAt: '2026-10-01T18:39:50.000Z' };
    const at = Date.parse(base.soldAt);
    expect(soldElsewhereLine(base, at + 10_000)).toBe('TAG-8841 was sold by Rajesh Verma just now.');
    expect(soldElsewhereLine(base, at + 120_000)).toBe('TAG-8841 was sold by Rajesh Verma on 2 Oct 2026, 00:09 IST.');
    expect(soldElsewhereLine({ ...base, soldBy: null }, at)).toBe('TAG-8841 was sold just now.');
  });
});
describe('recent stock-outs (EP-26-S13 AC4)', () => {
  it('opening a sale shows its time, seller, who recorded it, reference, invoice and each piece, with no amount', () => {
    const html = renderAs('Rajesh Verma', 'staff', <StockOutRecordView record={RECORD} />);
    for (const text of [
      '2 Oct 2026, 00:09 IST',
      'sold by Deepak Rao',
      'recorded by Rajesh Verma',
      'REF-2026-1182',
      'INV-2026-0855',
      'Antique Kundan Choker',
      'TAG-8841',
      '41.5900 g',
      'Floral Polki Bangles',
      '12.6000 g',
      '2 pieces',
      '54.1900',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).not.toMatch(/₹|INR|Amount|Value/);
  });
  it('the list shows nothing when no sale was recorded, and marks the open one', () => {
    expect(renderAs('Rajesh Verma', 'staff', <RecentStockOuts items={[]} openId={null} onOpen={() => {}} />)).toBe('');
    const html = renderAs('Rajesh Verma', 'staff', <RecentStockOuts items={[CARD]} openId="SO-109" onOpen={() => {}} />);
    expect(html).toContain('aria-expanded="true"');
  });
});
describe('a sale for a lead (EP-30)', () => {
  const LEAD = {
    leadId: 'LD-2026-208',
    title: 'Sharma wedding',
    customerName: 'Ramesh Sharma',
    customerId: 'CU-009',
  };
  async function leadCache(customerId: string | null) {
    const { queries, fake } = await cacheWith(['TAG-8841', 'TAG-9040']);
    fake.on('readLead', () => ok({ ok: true, lead: { ...LEAD, customerId } }));
    queries.subscribe(saleLeadQuery(LEAD.leadId), () => {});
    await flush();
    return queries;
  }
  const leadScreen = (queries: QueryClient) =>
    renderAs('Rajesh Verma', 'staff', <StockOut initialTags={['TAG-8841', 'TAG-9040']} initialLeadId={LEAD.leadId} />, { queries });
  it('the linked tags come from the route, comma separated, trimmed and upper-cased', () => {
    expect(tagsParam(' tag-9001,TAG-9002,, ')).toEqual(['TAG-9001', 'TAG-9002']);
    expect(tagsParam(undefined)).toEqual([]);
  });
  it('names the lead and its customer, lists the linked pieces and keeps the lock warning', async () => {
    const html = leadScreen(await leadCache('CU-009'));
    expect(html).toContain('For a lead');
    expect(html).toContain('LD-2026-208');
    expect(html).toContain('Sharma wedding · Ramesh Sharma');
    expect(html).toContain('Sold to <span class="font-semibold text-ink">Ramesh Sharma</span>');
    expect(html).toContain('Antique Kundan Choker');
    expect(html).toContain('Floral Polki Bangles');
    expect(html).toContain('This locks the pieces for good');
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>Take them out of stock/);
    expect(html).not.toMatch(/₹|INR|Amount/);
  });
  it('a lead with no customer asks for one, offers to add one, and the sale waits', async () => {
    const html = leadScreen(await leadCache(null));
    expect(html).toContain('Pick the customer for this sale.');
    expect(html).toContain('Add a customer');
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>Take them out of stock/);
  });
  it('the request carries the lead and the customer, and still no amount', async () => {
    const fake = fakeApi();
    fake.on('stockOut', () => ok({ ok: true, id: 'SO-120' }));
    const controller = createActionController({ def: stockOutAction, api: fake.api, newKey: () => 'k' });
    const input = { tagNos: ['TAG-9001', 'TAG-9002'], sellerId: 'u-staff', reference: 'REF-1', invoiceNo: 'INV-1', leadId: 'LD-2026-208', customerId: 'CU-009' };
    expect((await controller.run(input)).ok).toBe(true);
    expect(Object.keys(fake.callsOf('stockOut')[0]?.input as object).sort()).toEqual(['customerId', 'invoiceNo', 'leadId', 'reference', 'sellerId', 'tagNos']);
  });
  it('a sale record names its lead and customer codes', () => {
    const html = renderAs('Rajesh Verma', 'staff', <StockOutRecordView record={{ ...RECORD, leadId: 'LD-2026-208', customerId: 'CU-009' }} />);
    expect(html).toContain('For lead <span class="font-mono">LD-2026-208</span> · customer <span class="font-mono">CU-009</span>');
  });
});
describe('stock-out from an approved estimate', () => {
  const approved = estimateRecord({ ...APPROVED });
  async function estimateCache(estimate = approved, answers: Record<string, Answer> = {}) {
    const { queries, fake } = await cacheWith(['TAG-8841', 'TAG-9040'], answers);
    fake.on('listEstimates', () => ok({ ok: true, items: [estimateRow('EST-2026-001', { status: 'approved' })], nextCursor: null, pageSize: 25 }));
    fake.on('readEstimate', () => ok({ ok: true, estimate }));
    for (const def of [approvedEstimatesQuery, estimateQuery('EST-2026-001')]) queries.subscribe(def, () => {});
    await flush();
    return { queries, fake };
  }
  it('offers the approved estimates as a picker with no estimate chosen', async () => {
    const { queries } = await estimateCache();
    const html = renderAs('Rajesh Verma', 'staff', <StockOut />, { queries });
    expect(html).toContain('From an approved estimate');
    expect(html).toContain('EST-2026-001 · Meera Nair · 2 pieces');
    expect(html).toContain('Scan another tag');
  });
  it('a chosen estimate fills and locks the list, shows both IDs and the estimate customer', async () => {
    const { queries } = await estimateCache();
    const html = renderAs('Rajesh Verma', 'staff', <StockOut initialEstimateId="EST-2026-001" />, { queries });
    expect(html).toContain('Estimate ID');
    expect(html).toContain('Approval ID');
    expect(html).toContain('EA-2026-001');
    expect(html).toContain('Antique Kundan Choker');
    expect(html).toContain('Floral Polki Bangles');
    expect(html).toContain('the customer on the estimate');
    expect(html).toContain('They cannot be changed here.');
    expect(html).not.toContain('Scan another tag');
    expect(html).not.toContain('aria-label="Remove TAG-8841"');
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>Take them out of stock/);
    expect(html).not.toMatch(/₹|INR|Amount/);
  });
  it('the sale waits while a piece of the estimate is no longer in stock', async () => {
    const { queries } = await estimateCache(approved, { 'TAG-9040': () => ok(BILLED_BY_DEEPAK) });
    const html = renderAs('Rajesh Verma', 'staff', <StockOut initialEstimateId="EST-2026-001" />, { queries });
    expect(html).toContain('TAG-9040 was sold by Deepak Rao');
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>Take them out of stock/);
  });
  it('the request carries the estimate code and no customer or lead', async () => {
    expect(saleInput({ tagNos: ['TAG-8841'], sellerId: 'u-staff', reference: 'R', invoiceNo: 'I', leadId: '', approvalId: '', customerId: 'CU-001', estimateId: 'EST-2026-001' })).toEqual({
      tagNos: ['TAG-8841'],
      sellerId: 'u-staff',
      reference: 'R',
      invoiceNo: 'I',
      estimateId: 'EST-2026-001',
    });
  });
  it('the action refreshes the estimate reads for an estimate sale only', () => {
    const input = { tagNos: ['TAG-8841'], sellerId: 'u-staff', reference: 'R', invoiceNo: 'I' };
    const ops = (i: object) => stockOutAction.affects?.(i as never, undefined).map((r) => r.op);
    expect(ops({ ...input, estimateId: 'EST-2026-001' })).toEqual(expect.arrayContaining(['listEstimates', 'readEstimate', 'listStockOuts']));
    expect(ops(input)).not.toContain('listEstimates');
  });
  it('the owner and finance staff see the screen; staff outside finance do not and get no Stock-out in the rail', () => {
    expect(renderAs('Sanjay Seth', 'owner', <StockOut />)).toContain('From an approved estimate');
    expect(renderAs('Rajesh Verma', 'staff', <StockOut />, { teams: ['finance'] })).toContain('From an approved estimate');
    expect(renderAs('Rajesh Verma', 'staff', <StockOut />, { teams: ['sales'] })).not.toContain('From an approved estimate');
  });
});
