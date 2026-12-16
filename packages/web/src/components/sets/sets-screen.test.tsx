import { LIVE_CATALOGUE, type LiveEnvelope } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { canOpenRoute, navFor } from '../../nav';
import { createActionController } from '../../query/action-controller';
import { queriesForEvent } from '../../query/event-query-map';
import { createQueryClient, type QueryClient } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { isPrototypeRoute, screenFor } from '../registry';
import { referenceQuery } from '../reference/ReferencePicker';
import { drawerSetLine } from '../stock/PieceDrawer';
import { StockSuggestions, suggestionState } from './TagPicker';
import { FilterBar, filterSummary, NewSet, whyNotInSet, orderedMembers, SetCard, SetDetail, Sets } from './Sets';
import {
  addPieceToSetAction,
  applyAttention,
  createSetAction,
  filterInput,
  groupMembersByProduct,
  groupSetsByType,
  isFiltered,
  NO_FILTERS,
  sortSets,
  totalsLine,
  totalsOf,
  weightLine,
  missingLine,
  missingTags,
  pieceCountWord,
  removePieceFromSetAction,
  removeSetImageAction,
  sellSetAction,
  type SetMember,
  setLine,
  setQuery,
  setsQuery,
  swapSetPieceAction,
  WEIGHT_RANGES,
} from './set-queries';

const TYPE = { id: 'SET-T-001', name: 'Bridal' };
const item = (over: Record<string, unknown> = {}) => ({
  id: 'SET-001',
  name: 'Meena bridal set',
  setType: TYPE,
  status: 'open',
  pieceCount: 3,
  grossG: '107.3000',
  pureGoldG: '93.1800',
  unavailableCount: 0,
  stockOutId: null,
  coverFileId: 'F-001',
  createdAt: '2026-12-01T05:00:00.000Z',
  version: 4,
  ...over,
});
const member = (tagNo: string, status: SetMember['status'] = 'in_stock', product: string | null = 'Haram') => ({ tagNo, name: `Piece ${tagNo}`, product, purity: '22K', grossG: '48.6500', pureGoldG: '41.5900', photoFileId: null, status });
const record = (over: Record<string, unknown> = {}, members = [member('TAG-8841'), member('TAG-8842'), member('TAG-8843')]) => ({
  ok: true,
  set: { ...item(), images: [], members, ...over },
});
const ENTRIES = [
  { id: 'SET-T-001', name: 'Bridal', status: 'active', sortOrder: 1, version: 1 },
  { id: 'SET-T-002', name: 'Festival', status: 'active', sortOrder: 2, version: 1 },
  { id: 'SET-T-003', name: 'Gift', status: 'retired', sortOrder: 3, version: 2 },
];
const CATEGORIES = [
  { id: 'CAT-001', name: 'Haram', status: 'active', sortOrder: 1, version: 1 },
  { id: 'CAT-002', name: 'Bangles', status: 'active', sortOrder: 2, version: 1 },
  { id: 'CAT-003', name: 'Old kind', status: 'retired', sortOrder: 3, version: 1 },
];
const SELLERS = [
  { userId: 'u-staff', name: 'Rajesh Verma', role: 'staff' },
  { userId: 'u-owner', name: 'Sanjay Seth', role: 'owner' },
];

/** A cache whose reads have answered before the screen renders. */
async function cache(sets: ReturnType<typeof item>[], detail?: ReturnType<typeof record>) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('listSets', (input) => ok({ ok: true, items: sets.filter((s) => s.status === (input as { status: string }).status), nextCursor: null, pageSize: 50 }));
  fake.on('readSet', () => ok(detail ?? record()));
  fake.on('listReference', (input) => ok({ ok: true, entries: (input as { list: string }).list === 'categories' ? CATEGORIES : ENTRIES }));
  fake.on('listSellers', () => ok({ ok: true, items: SELLERS, nextCursor: null, pageSize: 200 }));
  const defs = [setsQuery('open'), setsQuery('sold'), referenceQuery('setTypes'), referenceQuery('categories'), setQuery(detail ? detail.set.id : 'SET-001')];
  for (const def of defs) queries.subscribe(def, () => {});
  await flush();
  return { queries, fake, clock };
}
const open = (queries: QueryClient, role: 'staff' | 'owner' = 'staff') =>
  renderAs(role === 'staff' ? 'Rajesh Verma' : 'Sanjay Seth', role, <Sets />, { queries, path: '/' });
const detail = (queries: QueryClient, id = 'SET-001') => renderAs('Rajesh Verma', 'staff', <SetDetail id={id} />, { queries });

describe('the Sets screen is wired (sets)', () => {
  it('the route opens the wired screen for staff and the owner, in both rails; a karigar cannot open it', () => {
    expect(screenFor('sets')).toBe(Sets);
    expect(isPrototypeRoute('sets')).toBe(false);
    expect(canOpenRoute('staff', 'sets')).toBe(true);
    expect(canOpenRoute('owner', 'sets')).toBe(true);
    expect(canOpenRoute('karigar', 'sets')).toBe(false);
    for (const role of ['staff', 'owner'] as const) {
      expect(navFor(role).flatMap((s) => s.items.map((i) => i.id))).toContain('sets');
    }
  });
});
describe('the list of sets', () => {
  it('shows each open set with its type, its pieces and how many are not in stock', async () => {
    const { queries } = await cache([item(), item({ id: 'SET-002', name: 'Diwali', setType: { id: 'SET-T-002', name: 'Festival' }, pieceCount: 1, unavailableCount: 1 })]);
    const html = open(queries);
    expect(html).toContain('Meena bridal set');
    expect(html).toContain('SET-001</span> · Bridal');
    expect(html).toContain('3 pieces');
    expect(html).toContain('1 piece · 1 not in stock');
    // The type is named once on a card, on the line with the code.
    expect(html).not.toContain('Bridal · 3 pieces');
    expect(html).not.toContain('Festival · 1 piece');
    // Every set is one card, on one page.
    expect(html).toContain('aria-label="Open Meena bridal set"');
    expect(html).toContain('aria-label="Open Diwali"');
  });
  it('a card shows the cover picture when its link is in, and a placeholder when there is none', () => {
    const set = item() as never;
    const withPhoto = renderAs('Rajesh Verma', 'staff', <SetCard set={set} url="https://files.example/f1.jpg" onOpen={() => {}} />);
    expect(withPhoto).toContain('src="https://files.example/f1.jpg"');
    const without = renderAs('Rajesh Verma', 'staff', <SetCard set={set} onOpen={() => {}} />);
    expect(without).not.toContain('<img');
    expect(without).toContain('aria-label="No photo"');
  });
  it('words: a sold set names its stock-out and an empty list says so', async () => {
    expect(setLine({ setType: TYPE, pieceCount: 2, unavailableCount: 0, status: 'sold', stockOutId: 'SO-014' })).toBe('Bridal · 2 pieces · sold as SO-014');
    expect(pieceCountWord(1)).toBe('1 piece');
    const { queries } = await cache([]);
    expect(open(queries)).toContain('No open sets yet. Press &quot;Make a set&quot; to start one.');
  });
  it('the type picker offers the active types only, and only the owner sees "Add a set type"', async () => {
    const { queries } = await cache([item()]);
    const form = (role: 'staff' | 'owner') => renderAs(role === 'staff' ? 'Rajesh Verma' : 'Sanjay Seth', role, <NewSet onMade={() => {}} />, { queries });
    const staff = form('staff');
    expect(staff).toContain('Bridal');
    expect(staff).toContain('Festival');
    expect(staff).not.toContain('Gift');
    expect(staff).not.toContain('Add a set type');
    expect(form('owner')).toContain('Add a set type');
  });
});
describe('one set', () => {
  it('lists each piece with its status and an add-by-tag field', async () => {
    const { queries } = await cache([item()]);
    const html = detail(queries);
    expect(html).toContain('Meena bridal set');
    expect(html).toContain('SET-001');
    for (const tag of ['TAG-8841', 'TAG-8842', 'TAG-8843']) expect(html).toContain(tag);
    expect(html).toContain('Add a piece by its tag');
    expect(html).toContain('Sell set');
    expect(html).toContain('22K');
    expect(html).toContain('41.5900 g pure gold');
    expect(html).not.toContain('Not in stock:');
  });
  it('a piece out of stock is named with Remove and Replace, and the sale form stays', async () => {
    const { queries } = await cache(
      [item({ unavailableCount: 1 })],
      record({ unavailableCount: 1 }, [member('TAG-8841'), member('TAG-8842', 'billed'), member('TAG-8843')]),
    );
    const html = detail(queries);
    expect(html).toContain('Not in stock: TAG-8842. Remove it or replace it, then sell the set.');
    expect(html).toContain('aria-label="Remove TAG-8842"');
    expect(html).toContain('aria-label="Replace TAG-8842"');
    expect(html).not.toContain('aria-label="Replace TAG-8841"');
    expect(html).toContain('Sell set');
  });
  it('the sale form takes a reference and an invoice number, and the lead and the customer are optional', async () => {
    const { queries } = await cache([item()]);
    const html = detail(queries);
    expect(html).toContain('Reference number');
    expect(html).toContain('Tax invoice number');
    expect(html).toContain('Lead · optional');
    expect(html).toContain('Customer · if you know who bought it');
    expect(html).not.toMatch(/price|amount due|total value/i);
  });
  it('a sold set is a record: no add field, no sale form, no way to remove a piece', async () => {
    const { queries } = await cache(
      [],
      record({ status: 'sold', stockOutId: 'SO-014', unavailableCount: 0 }, [member('TAG-8841', 'billed'), member('TAG-8842', 'billed')]),
    );
    const html = detail(queries);
    expect(html).toContain('Sold as SO-014');
    expect(html).toContain('It cannot be changed');
    expect(html).not.toContain('Add a piece by its tag');
    expect(html).not.toContain('Sell set');
    expect(html).not.toContain('Remove');
  });
  it('adding a piece is by its tag only: no list of the available stock is offered', async () => {
    const { queries } = await cache([item()]);
    const html = detail(queries);
    expect(html).toContain('Add a piece by its tag');
    expect(html).not.toContain('Browse available stock');
    expect(html).not.toContain('Search the available stock');
  });
  it('the Make a set form takes the pieces in the same step: name, type, tags and pictures on one page', async () => {
    const { queries } = await cache([item()]);
    const html = renderAs('Rajesh Verma', 'staff', <NewSet onMade={() => {}} />, { queries });
    expect(html).toContain('Name of the set');
    expect(html).toContain('Type of set');
    expect(html).toContain('Pieces in the set');
    expect(html).toContain('Add a piece by its tag');
    expect(html).toContain('No pieces yet. You can also add them after the set is made.');
    expect(html).toContain('Pictures of the set · optional');
    expect(html).toContain('Make the set');
  });
  it('typing a tag lists the tagged pieces in stock to pick from, with photo, name, tag, purity and pure gold', () => {
    const card = (tagNo: string, over: Record<string, unknown> = {}) => ({
      tagNo, name: `Piece ${tagNo}`, purity: '22K', style: null, collection: null, huid: null, status: 'in_stock', version: 1,
      grossG: '48.6500', stoneG: '7.0600', pureGoldG: '41.5900', inStockAt: null, soldAt: null, photoFileId: null, ...over,
    }) as never;
    const items = [card('TAG-8841'), card('TAG-8842'), card('TAG-8843', { set: { id: 'SET-002', name: 'Diwali' } })];
    const html = renderAs('Rajesh Verma', 'staff', <StockSuggestions items={items} urls={new Map()} taken={['TAG-8842']} more={true} onPick={() => {}} />);
    expect(html).toContain('aria-label="Add TAG-8841"');
    expect(html).toContain('Piece TAG-8841');
    expect(html).toContain('22K');
    expect(html).toContain('41.5900 g');
    expect(html).toContain('aria-label="TAG-8842, Added"');
    expect(html).toContain('aria-label="TAG-8843, In SET-002 · Diwali"');
    expect(html).toContain('Keep typing to narrow the list.');
    expect(suggestionState({ tagNo: 'TAG-1' }, [])).toBeNull();
  });
  it('with nothing matching, the list says so', () => {
    const html = renderAs('Rajesh Verma', 'staff', <StockSuggestions items={[]} urls={new Map()} taken={[]} more={false} onPick={() => {}} />);
    expect(html).toContain('No tagged piece in stock matches that.');
  });
  it('a piece can go into a new set only while it is in stock and in no set', () => {
    expect(whyNotInSet({ tagNo: 'TAG-1', status: 'in_stock', set: null })).toBeNull();
    expect(whyNotInSet({ tagNo: 'TAG-1', status: 'in_stock' })).toBeNull();
    expect(whyNotInSet({ tagNo: 'TAG-1', status: 'billed' })).toBe('TAG-1 is not in stock.');
    expect(whyNotInSet({ tagNo: 'TAG-1', status: 'in_stock', set: { id: 'SET-002' } })).toBe('TAG-1 is already in SET-002.');
    expect(whyNotInSet({ tagNo: 'TAG-1', status: 'billed', set: { id: 'SET-002' } })).toBe('TAG-1 is already in SET-002.');
  });
  it('the Make a set form takes pictures too, optional, with the first as the cover', async () => {
    const { queries } = await cache([item()]);
    const html = renderAs('Rajesh Verma', 'staff', <NewSet onMade={() => {}} />, { queries });
    expect(html).toContain('Pictures of the set · optional');
    expect(html).toContain('Add pictures');
    expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(html).toContain("The first picture is the set&#x27;s cover.");
    expect(html).toContain('Make the set');
  });
  it('an open set offers "Add pictures" and says the cover falls back to the first piece photo', async () => {
    const { queries } = await cache([item()]);
    const html = detail(queries);
    expect(html).toContain('Pictures of the set');
    expect(html).toContain('Add pictures');
    expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(html).toContain('No picture of the whole set yet.');
  });
  it("the set's pictures are listed, the first is the cover, and an open set can remove one", async () => {
    const images = [
      { attachmentId: 'AT-2026-00001', fileId: 'FILE-1' },
      { attachmentId: 'AT-2026-00002', fileId: 'FILE-2' },
    ];
    const { queries } = await cache([item()], record({ images }));
    const html = detail(queries);
    expect(html).toContain('Cover');
    expect(html).toContain('Picture 2');
    expect(html).toContain('aria-label="Remove picture 1"');
    expect(html).toContain('aria-label="Remove picture 2"');
  });
  it('a sold set shows its pictures but takes and loses none; with none it shows no pictures card', async () => {
    const sold = { status: 'sold', stockOutId: 'SO-014', unavailableCount: 0 };
    const withImage = await cache([], record({ ...sold, images: [{ attachmentId: 'AT-2026-00001', fileId: 'FILE-1' }] }, [member('TAG-8841', 'billed')]));
    const html = detail(withImage.queries);
    expect(html).toContain('Pictures of the set');
    expect(html).not.toContain('Add pictures');
    expect(html).not.toContain('Remove picture');
    const none = await cache([], record(sold, [member('TAG-8841', 'billed')]));
    expect(detail(none.queries)).not.toContain('Pictures of the set');
  });
  it('removing a picture refreshes the set and the sets page', () => {
    expect((removeSetImageAction.affects?.({ attachmentId: 'AT-1' }, undefined) ?? []).map((r) => r.op)).toEqual(expect.arrayContaining(['readSet', 'listSets']));
  });
  it('pieces that need attention come first, then the rest in the order added', () => {
    const members = [member('TAG-1'), member('TAG-2', 'billed'), member('TAG-3'), member('TAG-4', 'stopped')];
    expect(orderedMembers(members).map((m) => m.tagNo)).toEqual(['TAG-2', 'TAG-4', 'TAG-1', 'TAG-3']);
  });
  it('a set opens on its own page with a way back to all sets', async () => {
    const { queries } = await cache([item()]);
    const html = renderAs('Rajesh Verma', 'staff', <SetDetail id="SET-001" onBack={() => {}} />, { queries });
    expect(html).toContain('← All sets');
  });
  it('missing tags: only the pieces that are not in stock, in the order added', () => {
    const members = [member('TAG-1'), member('TAG-2', 'stopped'), member('TAG-3', 'scrapped')];
    expect(missingTags(members)).toEqual(['TAG-2', 'TAG-3']);
    expect(missingLine(['TAG-2', 'TAG-3'])).toBe('Not in stock: TAG-2, TAG-3. Remove them or replace them, then sell the set.');
  });
  it('the piece drawer names its set', () => {
    expect(drawerSetLine({ id: 'SET-001', name: 'Meena bridal set', status: 'open' })).toBe('In set SET-001 · Meena bridal set');
    expect(drawerSetLine({ id: 'SET-001', name: 'Meena bridal set', status: 'sold' })).toBe('In sold set SET-001 · Meena bridal set');
  });
});
describe('the actions', () => {
  it('createSet sends the name and the type code and refreshes the sets', async () => {
    const fake = fakeApi();
    fake.on('createSet', () => ok({ ok: true, id: 'SET-005' }));
    const controller = createActionController({ def: createSetAction, api: fake.api, newKey: () => 'k' });
    expect(await controller.run({ name: 'Meena bridal set', setTypeId: 'SET-T-001' })).toMatchObject({ ok: true, data: { id: 'SET-005' } });
    expect(fake.callsOf('createSet')[0]?.input).toEqual({ name: 'Meena bridal set', setTypeId: 'SET-T-001' });
    expect((createSetAction.affects?.({ name: '', setTypeId: 'SET-T-001' }, undefined) ?? []).map((r) => r.op)).toContain('listSets');
  });
  it('adding, removing and swapping refresh the sets, the set and the piece drawers that name the set', () => {
    for (const def of [addPieceToSetAction, removePieceFromSetAction, swapSetPieceAction]) {
      const ops = (def.affects?.({} as never, undefined) ?? []).map((r) => r.op);
      expect(ops).toEqual(expect.arrayContaining(['listSets', 'readSet', 'readPiece']));
    }
  });
  it('a refused add shows the server sentence and sends the same tag again unchanged', async () => {
    const fake = fakeApi();
    const sentence = 'TAG-8850 is already in SET-002. Take it out there first.';
    fake.on('addPieceToSet', () => fail('rule_refused', sentence));
    const controller = createActionController({ def: addPieceToSetAction, api: fake.api, newKey: () => 'k' });
    expect(await controller.run({ setId: 'SET-001', tagNo: 'TAG-8850' })).toMatchObject({ ok: false, code: 'rule_refused', message: sentence });
    expect(controller.getSnapshot().refusal?.message).toBe(sentence);
  });
  it('sellSet sends the sale fields, with the lead and the customer left out when none is chosen', async () => {
    const fake = fakeApi();
    fake.on('sellSet', () => ok({ ok: true, id: 'SO-014' }));
    const controller = createActionController({ def: sellSetAction, api: fake.api, newKey: () => 'k' });
    const plain = { setId: 'SET-001', sellerId: 'u-staff', reference: 'REF-2026-1182', invoiceNo: 'INV-2026-0855' };
    expect(await controller.run(plain)).toMatchObject({ ok: true, data: { id: 'SO-014' } });
    expect(fake.callsOf('sellSet')[0]?.input).toEqual(plain);
    expect(Object.keys(fake.callsOf('sellSet')[0]?.input as object)).not.toContain('leadId');
    const withLead = { ...plain, leadId: 'LD-2026-208', customerId: 'CU-009' };
    await controller.run(withLead);
    expect(fake.callsOf('sellSet')[1]?.input).toEqual(withLead);
  });
  it('a refused sale shows the server sentence naming the tags', async () => {
    const fake = fakeApi();
    const sentence = 'Not in stock: TAG-8842. Remove it or swap in another piece, then sell the set again.';
    fake.on('sellSet', () => fail('rule_refused', sentence));
    const controller = createActionController({ def: sellSetAction, api: fake.api, newKey: () => 'k' });
    expect(await controller.run({ setId: 'SET-001', reference: 'R', invoiceNo: 'I' })).toMatchObject({ ok: false, message: sentence });
    expect(controller.getSnapshot().refusal?.message).toBe(sentence);
  });
  it('a sale refreshes what a stock-out refreshes, and a sale for a lead also its routing and the lead lists', () => {
    const base = sellSetAction.affects?.({ setId: 'SET-001', reference: '', invoiceNo: '' }, undefined) ?? [];
    expect(base.map((r) => r.op).sort()).toEqual(
      ['listAuditEntries', 'listPieces', 'listSets', 'listStockOuts', 'readPiece', 'readRailBadges', 'readSet', 'readStockOutToday', 'readStockTotals'].sort(),
    );
    const lead = sellSetAction.affects?.({ setId: 'SET-001', reference: '', invoiceNo: '', leadId: 'LD-2026-208', customerId: 'CU-009' }, undefined) ?? [];
    expect(lead.map((r) => r.op)).toEqual(expect.arrayContaining(['readLeadRouting', 'listLeadLineMatches', 'readLead', 'listLeads', 'listCustomers']));
  });
});
describe('live updates', () => {
  const setEvent = (entityVersion: number): LiveEnvelope => ({
    seq: 1,
    name: LIVE_CATALOGUE['set.changed'].name,
    entityType: LIVE_CATALOGUE['set.changed'].entityType,
    entityId: 'SET-001',
    entityVersion,
    emittedAt: '2026-12-15T10:00:00.000Z',
    audience: { channels: ['role:staff', 'role:owner'] },
  });
  const billed = (entityId: string): LiveEnvelope => ({
    ...setEvent(9),
    name: LIVE_CATALOGUE['piece.billed'].name,
    entityType: LIVE_CATALOGUE['piece.billed'].entityType,
    entityId,
  });
  const deliver = async (queries: QueryClient, clock: ReturnType<typeof fakeTimers>, e: LiveEnvelope) => {
    queries.invalidate(queriesForEvent(e, { userId: 'u-staff' }), { entity: { id: e.entityId, version: e.entityVersion } });
    await clock.advance(300);
    await flush();
  };
  it('a newer set version refetches the set; the version already held does not', async () => {
    const { queries, fake, clock } = await cache([item()]);
    expect(fake.callsOf('readSet')).toHaveLength(1);
    await deliver(queries, clock, setEvent(4));
    expect(fake.callsOf('readSet')).toHaveLength(1);
    await deliver(queries, clock, setEvent(5));
    expect(fake.callsOf('readSet')).toHaveLength(2);
  });
  it('a piece sold at another counter refetches the set, so the member shows Billed and the missing line appears', async () => {
    const { queries, fake, clock } = await cache([item()]);
    fake.on('readSet', () => ok(record({ unavailableCount: 1, version: 5 }, [member('TAG-8841'), member('TAG-8842', 'billed'), member('TAG-8843')])));
    await deliver(queries, clock, billed('TAG-8842'));
    expect(fake.callsOf('readSet')).toHaveLength(2);
    expect(detail(queries)).toContain('Not in stock: TAG-8842.');
  });
});

describe('filters, grouping and totals', () => {
  const festival = item({ id: 'SET-002', name: 'Diwali', setType: { id: 'SET-T-002', name: 'Festival' }, pieceCount: 1, grossG: '48.6500', pureGoldG: '41.5900' });
  const second = item({ id: 'SET-003', name: 'Coins', pieceCount: 2, grossG: '4.0000', pureGoldG: '4.0000' });
  const all = [festival, item(), second] as never[];
  it('only the filters that are chosen go to the server; a weight band becomes its from and up-to grams', () => {
    expect(filterInput(NO_FILTERS)).toEqual({});
    expect(filterInput({ typeId: 'SET-T-001', categoryId: 'CAT-001', text: '  haram ', range: '50to100', attention: false })).toEqual({
      setTypeId: 'SET-T-001',
      categoryId: 'CAT-001',
      q: 'haram',
      minPureG: '50',
      maxPureG: '99.9999',
    });
    expect(filterInput({ ...NO_FILTERS, range: 'under50' })).toEqual({ maxPureG: '49.9999' });
    expect(filterInput({ ...NO_FILTERS, range: 'over200' })).toEqual({ minPureG: '200' });
    expect(filterInput({ ...NO_FILTERS, attention: true })).toEqual({});
    expect(isFiltered(NO_FILTERS)).toBe(false);
    expect(isFiltered({ ...NO_FILTERS, typeId: 'SET-T-002' })).toBe(true);
    expect(isFiltered({ ...NO_FILTERS, attention: true })).toBe(true);
    expect(setsQuery('open', { ...NO_FILTERS, text: 'bridal', range: 'over200' }).key).not.toBe(setsQuery('open').key);
  });
  it('the weight bands leave no gap and no overlap, to four decimals', () => {
    const bands = WEIGHT_RANGES.filter((r) => r.id !== 'any');
    expect(bands.map((r) => [r.id, 'minPureG' in r ? r.minPureG : null, 'maxPureG' in r ? r.maxPureG : null])).toEqual([
      ['under50', null, '49.9999'],
      ['50to100', '50', '99.9999'],
      ['100to200', '100', '199.9999'],
      ['over200', '200', null],
    ]);
  });
  it('"needs attention" keeps only the sets with a piece out of stock; the sort puts them in the order asked for', () => {
    const rows = [item({ id: 'A', name: 'Beta', pureGoldG: '10.0000' }), item({ id: 'B', name: 'Alpha', pureGoldG: '30.0000', unavailableCount: 2 }), item({ id: 'C', name: 'Gamma', pureGoldG: '20.0000' })] as never[];
    expect(applyAttention(rows, NO_FILTERS)).toHaveLength(3);
    expect(applyAttention(rows, { ...NO_FILTERS, attention: true }).map((x: { id: string }) => x.id)).toEqual(['B']);
    const ids = (sort: 'newest' | 'heaviest' | 'lightest' | 'name') => sortSets(rows, sort).map((x: { id: string }) => x.id);
    expect(ids('newest')).toEqual(['A', 'B', 'C']);
    expect(ids('heaviest')).toEqual(['B', 'C', 'A']);
    expect(ids('lightest')).toEqual(['A', 'C', 'B']);
    expect(ids('name')).toEqual(['B', 'A', 'C']);
  });
  it('the sets are grouped by type in the order of the owner\'s list, each group with its sets, pieces and weights', () => {
    const groups = groupSetsByType(all, ['SET-T-001', 'SET-T-002']);
    expect(groups.map((g) => g.name)).toEqual(['Bridal', 'Festival']);
    expect(groups[0]).toMatchObject({ sets: 2, pieces: 5, grossG: '111.3000', pureGoldG: '97.1800' });
    expect(groups[1]).toMatchObject({ sets: 1, pieces: 1, grossG: '48.6500', pureGoldG: '41.5900' });
    expect(groupSetsByType(all, ['SET-T-002', 'SET-T-001']).map((g) => g.name)).toEqual(['Festival', 'Bridal']);
    expect(totalsLine(groups[0])).toBe('2 sets · 5 pieces · 111.3000 g on the scale · 97.1800 g pure gold');
    expect(totalsLine(totalsOf([festival as never]))).toBe('1 set · 1 piece · 48.6500 g on the scale · 41.5900 g pure gold');
  });
  it('the sets page has no description line under its title', async () => {
    const { queries } = await cache([item()]);
    expect(open(queries)).not.toContain('Every set on one page');
  });
  it('the sets page shows a heading per type with its totals, and the whole list\'s totals', async () => {
    const { queries } = await cache(all as never);
    const html = open(queries);
    expect(html).toContain('aria-label="Bridal sets"');
    expect(html).toContain('aria-label="Festival sets"');
    expect(html).toContain('2 sets · 5 pieces · 111.3000 g on the scale · 97.1800 g pure gold');
    expect(html).toContain('3 sets · 6 pieces · 159.9500 g on the scale · 138.7700 g pure gold');
    expect(html).toContain('93.1800 g pure gold');
  });
  it('the filters are dropdowns to choose from: every type, every kind, the weight bands, attention, group and sort', async () => {
    const { queries } = await cache([item()]);
    const noop = () => {};
    const html = renderAs('Rajesh Verma', 'staff', <FilterBar filters={NO_FILTERS} onChange={noop} group="type" onGroup={noop} sort="newest" onSort={noop} />, { queries });
    for (const text of ['Find a set', 'Type of set', 'All types', 'Bridal', 'Festival', 'Holding a piece of', 'Any kind', 'Haram', 'Bangles', 'Weight of the set', 'Any weight', 'Under 50 g', '50 to 100 g', '100 to 200 g', '200 g and over', 'Needs attention', 'All sets', 'Group by', 'One list', 'Sort by', 'Heaviest first', 'Name A to Z']) {
      expect(html).toContain(text);
    }
    // Retired entries are not offered, and nothing asks for a weight to be typed.
    expect(html).not.toContain('Gift');
    expect(html).not.toContain('Old kind');
    expect(html).not.toContain('Pure gold from');
    expect(html).toContain('A piece in a set can leave stock on its own');
    expect(html).not.toMatch(/scrap/i);
    expect(html).not.toContain('Showing:');
    // Each filter is a dropdown, not a row of buttons.
    expect(html.match(/<select/g)?.length).toBe(6);
    expect(html).not.toContain('aria-pressed=');
  });
  it('what is in force is said in words, with one button to clear it', async () => {
    const { queries } = await cache([item()]);
    const noop = () => {};
    const filters = { typeId: 'SET-T-001', categoryId: 'CAT-001', text: '', range: '50to100' as const, attention: true };
    expect(filterSummary(filters, 'Bridal', 'Haram')).toBe('Bridal · holding Haram · 50 to 100 g · needs attention');
    expect(filterSummary({ ...NO_FILTERS, text: ' coins ' }, undefined, undefined)).toBe('matching "coins"');
    const html = renderAs('Rajesh Verma', 'staff', <FilterBar filters={filters} onChange={noop} group="type" onGroup={noop} sort="newest" onSort={noop} />, { queries });
    expect(html).toContain('Showing:');
    expect(html).toContain('Bridal · holding Haram · 50 to 100 g · needs attention');
    expect(html).toContain('Clear all filters');
  });
  it('the pieces of a set group by product with the count and the sum of their weights, a piece with no product last', () => {
    const members = [member('TAG-1', 'in_stock', 'Haram'), member('TAG-2', 'in_stock', null), member('TAG-3', 'in_stock', 'Bangles'), member('TAG-4', 'in_stock', 'Haram')];
    const groups = groupMembersByProduct(members);
    expect(groups.map((g) => g.product)).toEqual(['Bangles', 'Haram', 'No product recorded']);
    expect(groups[1]).toMatchObject({ pieces: 2, grossG: '97.3000', pureGoldG: '83.1800' });
    expect(weightLine(groups[1])).toBe('2 pieces · 97.3000 g on the scale · 83.1800 g pure gold');
  });
  it('a set page shows its total weight, each piece\'s weights and the product grouping choice', async () => {
    const { queries } = await cache([item()]);
    const html = detail(queries);
    expect(html).toContain('3 pieces · 107.3000 g on the scale · 93.1800 g pure gold');
    expect(html).toContain('41.5900 g pure gold · 48.6500 g on the scale');
    expect(html).toContain('Group by');
    expect(html).toContain('Product');
  });
});
