import { describe, expect, it } from 'vitest';
import { createQueryClient, type QueryClient } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { CategoryPicker, PurityPicker, referenceQuery, StylePicker, SubTypePicker, subTypeQuery } from './ReferencePicker';
const entry = (id: string, name: string, sortOrder: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  status: 'active',
  sortOrder,
  version: 1,
  ...extra,
});
const purities = [
  entry('PUR-001', '24K', 1, { label: '24K', fineness: 999 }),
  entry('PUR-002', '22K', 2, { label: '22K', fineness: 916 }),
  entry('PUR-003', '18K', 3, { label: '18K', fineness: 750 }),
  entry('PUR-004', '14K', 4, { label: '14K', fineness: 585 }),
];
const styles = [
  entry('STY-001', 'Chettinad', 1),
  entry('STY-002', 'Temple', 2),
  entry('STY-005', 'Antique', 5, { status: 'retired' }),
  entry('STY-003', 'Kundan', 6),
];
/** A cache whose read of `list` has been answered by `answer` (a function, so a test can change it). */
async function cache(list: 'purities' | 'styles' | 'categories', answer: () => ReturnType<typeof ok>) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('listReference', () => answer());
  queries.subscribe(referenceQuery(list), () => {});
  await flush();
  return { queries, fake };
}
const options = (html: string) => [...html.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1], m[2]]);
const render = (node: React.ReactNode, queries: QueryClient) => renderAs('Rajesh Verma', 'staff', node, { queries });
describe('reference pickers (EP-15-S5)', () => {
  it('AC1: the purity picker offers the four purities in order as "22K (916)", each sending its code', async () => {
    const { queries, fake } = await cache('purities', () => ok({ ok: true, entries: purities }));
    const html = render(<PurityPicker label="Purity" value="" onChange={() => {}} />, queries);
    expect(options(html)).toEqual([
      ['', 'Pick a purity'],
      ['PUR-001', '24K (999)'],
      ['PUR-002', '22K (916)'],
      ['PUR-003', '18K (750)'],
      ['PUR-004', '14K (585)'],
    ]);
    expect(fake.callsOf('listReference')[0].input).toEqual({ list: 'purities', includeRetired: true });
  });
  it('AC2: an entry added on the server is offered after the next read', async () => {
    let entries = [entry('CAT-001', 'Temple Haram', 1)];
    const { queries } = await cache('categories', () => ok({ ok: true, entries }));
    expect(render(<CategoryPicker label="Kind" value="" onChange={() => {}} />, queries)).not.toContain('Vanki');
    entries = [...entries, entry('CAT-012', 'Vanki', 2)];
    await queries.refetch(referenceQuery('categories'));
    expect(options(render(<CategoryPicker label="Kind" value="" onChange={() => {}} />, queries))).toContainEqual(['CAT-012', 'Vanki']);
  });
  it('AC3: a retired current value shows marked as retired, and is not offered for another record', async () => {
    const { queries } = await cache('styles', () => ok({ ok: true, entries: styles }));
    const editing = options(render(<StylePicker label="Style" value="STY-005" onChange={() => {}} />, queries));
    expect(editing).toContainEqual(['STY-005', 'Antique (retired)']);
    expect(editing.map(([, text]) => text)).toEqual(['Pick a style', 'Antique (retired)', 'Chettinad', 'Temple', 'Kundan']);
    const fresh = options(render(<StylePicker label="Style" value="" onChange={() => {}} />, queries));
    expect(fresh.map(([v]) => v)).not.toContain('STY-005');
  });
  it('AC4: while the list loads it shows the loading state; a failed read shows the error with Try again', async () => {
    const pending = renderAs('Rajesh Verma', 'staff', <PurityPicker label="Purity" value="" onChange={() => {}} />);
    expect(pending).toContain('Loading the purity list…');
    expect(pending).toContain('role="status"');
    const { queries } = await cache('purities', () => networkFail());
    const failed = render(<PurityPicker label="Purity" value="" onChange={() => {}} />, queries);
    expect(failed).toContain('The purity list could not be loaded.');
    expect(failed).toContain('Try again');
    const refused = await cache('purities', () => fail('forbidden', 'A karigar can only work on their own jobs.'));
    expect(render(<PurityPicker label="Purity" value="" onChange={() => {}} />, refused.queries)).not.toContain('Try again');
  });
  it('AC5: on a tag, the category picker offers the parcel\'s kinds first with how many are still to tag, then every other active kind', async () => {
    const kinds = [entry('CAT-001', 'Temple Haram · Chettinad', 1), entry('CAT-002', 'Kundan Choker', 2), entry('CAT-003', 'Polki Kada', 3), entry('CAT-004', 'Old Mala', 4, { status: 'retired' })];
    const { queries } = await cache('categories', () => ok({ ok: true, entries: kinds }));
    const html = render(
      <CategoryPicker
        label="Kind of item"
        value=""
        onChange={() => {}}
        listed={[{ id: 'CAT-001', remaining: 1 }, { id: 'CAT-003', remaining: 2 }]}
        listedLabel="On this parcel"
        otherLabel="Other kinds"
      />,
      queries,
    );
    expect(options(html)).toEqual([
      ['', 'Pick a category'],
      ['CAT-001', 'Temple Haram · Chettinad · 1 of these still to tag'],
      ['CAT-003', 'Polki Kada · 2 of these still to tag'],
      ['CAT-002', 'Kundan Choker'],
    ]);
    expect(html).toContain('<optgroup label="On this parcel">');
    expect(html).toContain('<optgroup label="Other kinds">');
    // The retired CAT-004 is not on the list, so it is not offered.
    expect(html).not.toContain('Old Mala');
  });
  it('on a tag, a kind the owner retired after the parcel was listed is still offered from the manifest, marked as retired', async () => {
    const kinds = [entry('CAT-001', 'Temple Haram', 1, { status: 'retired' }), entry('CAT-002', 'Nakas', 2), entry('CAT-003', 'Kasu Mala', 3, { status: 'retired' })];
    const { queries } = await cache('categories', () => ok({ ok: true, entries: kinds }));
    const html = render(
      <CategoryPicker label="Kind of item" value="CAT-001" onChange={() => {}} listed={[{ id: 'CAT-001', remaining: 2 }, { id: 'CAT-002', remaining: 1 }]} />,
      queries,
    );
    // CAT-003 is retired and not on the manifest: not offered. The held CAT-001 shows once.
    expect(options(html)).toEqual([
      ['', 'Pick a category'],
      ['CAT-001', 'Temple Haram (retired) · 2 of these still to tag'],
      ['CAT-002', 'Nakas · 1 of these still to tag'],
    ]);
  });
  describe('sub-type picker', () => {
    const sub = (id: string, categoryId: string, name: string, sortOrder: number, status = 'active') => ({ id, categoryId, name, status, sortOrder, version: 1 });
    const subTypes = [
      sub('SUB-001', 'CAT-005', 'Light', 1),
      sub('SUB-002', 'CAT-005', 'Exclusive', 2),
      sub('SUB-003', 'CAT-005', 'Heavy', 3, 'retired'),
      sub('SUB-004', 'CAT-004', 'Cash light', 1),
    ];
    async function subCache(entries: unknown[] = subTypes) {
      const fake = fakeApi();
      const clock = fakeTimers();
      const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
      fake.on('listSubTypes', () => ok({ ok: true, entries }));
      queries.subscribe(subTypeQuery(), () => {});
      await flush();
      return { queries, fake };
    }
    const picker = (queries: QueryClient, categoryId: string, value = '') =>
      render(<SubTypePicker label="Sub-type" categoryId={categoryId} value={value} onChange={() => {}} />, queries);
    it('offers only the active sub-types of the chosen category, in order, each sending its code', async () => {
      const { queries, fake } = await subCache();
      expect(options(picker(queries, 'CAT-005'))).toEqual([
        ['', 'No sub-type'],
        ['SUB-001', 'Light'],
        ['SUB-002', 'Exclusive'],
      ]);
      expect(fake.callsOf('listSubTypes')[0].input).toEqual({ includeRetired: true });
    });
    it('shows a retired sub-type the record holds, marked as retired', async () => {
      const { queries } = await subCache();
      expect(options(picker(queries, 'CAT-005', 'SUB-003')).map(([, text]) => text)).toEqual(['No sub-type', 'Heavy (retired)', 'Light', 'Exclusive']);
    });
    it('renders nothing for a category without sub-types and when no category is chosen; a held retired value still shows', async () => {
      const { queries } = await subCache();
      expect(picker(queries, 'CAT-001')).toBe('');
      expect(picker(queries, '')).toBe('');
      const none = await subCache([sub('SUB-003', 'CAT-005', 'Heavy', 1, 'retired')]);
      expect(picker(none.queries, 'CAT-005')).toBe('');
      expect(picker(none.queries, 'CAT-005', 'SUB-003')).toContain('Heavy (retired)');
    });
    it('shows the loading state while the list is read', () => {
      expect(renderAs('Rajesh Verma', 'staff', <SubTypePicker label="Sub-type" categoryId="CAT-005" value="" onChange={() => {}} />)).toContain('Loading the sub-type list…');
    });
  });
});
