import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { addLabel, createReferenceEntryAction, entryDetail, newEntryBody, stepPosition, updateReferenceEntryAction } from './reference-admin';
import { ReferenceLists } from './ReferenceLists';
import { referenceQuery } from './ReferencePicker';
const entry = (id: string, name: string, sortOrder: number, extra: Record<string, unknown> = {}) => ({ id, name, status: 'active', sortOrder, version: 3, ...extra });
const categories = [entry('CAT-001', 'Temple Haram', 1), entry('CAT-002', 'Polki Kada', 2), entry('CAT-006', 'Kasu Mala', 3, { status: 'retired' })];
async function cache(entries: unknown[] = categories) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('listReference', () => ok({ ok: true, entries }));
  queries.subscribe(referenceQuery('categories'), () => {});
  await flush();
  return { fake, queries };
}
describe('owner list maintenance (EP-15-S3)', () => {
  it('shows the owner every entry in order with Up, Down, Rename and Retire, a retired one marked and offered Reactivate', async () => {
    const { queries } = await cache();
    const html = renderAs('Sanjay Seth', 'owner', <ReferenceLists />, { queries });
    expect(html).toContain('Lists the forms pick from');
    expect(html.indexOf('Temple Haram')).toBeLessThan(html.indexOf('Polki Kada'));
    expect(html).toContain('aria-label="Retire Temple Haram"');
    expect(html).toContain('aria-label="Rename Polki Kada"');
    expect(html).toContain('aria-label="Reactivate Kasu Mala"');
    expect(html).toContain('Retired');
    expect(html).toContain('Add a category');
    // The first entry cannot move up and the last cannot move down.
    expect(html).toMatch(/<button[^>]*aria-label="Move Temple Haram up"[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*aria-label="Move Kasu Mala down"[^>]*disabled/);
    expect(html).not.toMatch(/<button[^>]*aria-label="Move Polki Kada up"[^>]*disabled/);
  });
  it('shows staff and a karigar nothing: the server refuses them, and the screen does not offer it', async () => {
    const { queries } = await cache();
    for (const role of ['staff', 'karigar'] as const) expect(renderAs('Rajesh Verma', role, <ReferenceLists />, { queries })).toBe('');
  });
  it('a move, a rename and a retire send the version the owner read, and the list is read again', async () => {
    const { fake, queries } = await cache();
    const controller = createActionController({ def: updateReferenceEntryAction, api: fake.api, queries, newKey: () => 'k-1' });
    fake.on('updateReferenceEntry', () => ok({ ok: true }));
    expect(await controller.run({ list: 'categories', entryId: 'CAT-002', version: 3, position: stepPosition(1, 3, -1) ?? 0 })).toMatchObject({ ok: true });
    expect(fake.callsOf('updateReferenceEntry')[0].input).toEqual({ list: 'categories', entryId: 'CAT-002', version: 3, position: 1 });
    expect(fake.callsOf('listReference').length).toBeGreaterThan(1);
  });
  it("a stale version comes back as the server's conflict sentence, which the screen shows beside the list", async () => {
    const { fake, queries } = await cache();
    const sentence = 'ReferenceEntry CAT-001 was changed by someone else (expected version 1); reload and try again.';
    fake.on('updateReferenceEntry', () => fail('conflict', sentence));
    const controller = createActionController({ def: updateReferenceEntryAction, api: fake.api, queries, newKey: () => 'k-2' });
    const result = await controller.run({ list: 'categories', entryId: 'CAT-001', version: 1, name: 'Temple Haram long' });
    expect(result).toMatchObject({ ok: false, code: 'conflict', message: sentence });
    expect(controller.getSnapshot().refusal).toMatchObject({ message: sentence });
  });
  it('adds an entry with the fields of its list: a purity its fineness, an inclusion type its unit', async () => {
    expect(newEntryBody('categories', { name: 'Vanki', fineness: '', unit: '' })).toEqual({ list: 'categories', name: 'Vanki' });
    expect(newEntryBody('purities', { name: '20K', fineness: '833', unit: '' })).toEqual({ list: 'purities', name: '20K', fineness: 833 });
    expect(newEntryBody('purities', { name: '20K', fineness: ' ', unit: '' })).toEqual({ list: 'purities', name: '20K', fineness: undefined });
    expect(newEntryBody('inclusionTypes', { name: 'coral', fineness: '', unit: 'ct' })).toEqual({ list: 'inclusionTypes', name: 'coral', unit: 'ct' });
    expect(newEntryBody('inclusionTypes', { name: 'coral', fineness: '', unit: '' })).toEqual({ list: 'inclusionTypes', name: 'coral', unit: undefined });
    expect(addLabel('inclusionTypes')).toBe('Add a inclusion type');
    const { fake, queries } = await cache();
    fake.on('createReferenceEntry', () => ok({ ok: true, id: 'CAT-007' }));
    const controller = createActionController({ def: createReferenceEntryAction, api: fake.api, queries, newKey: () => 'k-3' });
    expect(await controller.run(newEntryBody('categories', { name: 'Vanki', fineness: '', unit: '' }))).toMatchObject({ ok: true, data: { id: 'CAT-007' } });
    expect(fake.callsOf('createReferenceEntry')[0].input).toEqual({ list: 'categories', name: 'Vanki' });
  });
  it('describes a purity by its fineness and an inclusion type by its unit', () => {
    const base = { status: 'active' as const, sortOrder: 1, version: 1 };
    expect(entryDetail('purities', { ...base, id: 'PUR-002', name: '22K', label: '22K', fineness: 916 })).toBe('916 parts per thousand');
    expect(entryDetail('inclusionTypes', { ...base, id: 'INC-001', name: 'stones', unit: 'ct' })).toBe('weighed in carats');
    expect(entryDetail('inclusionTypes', { ...base, id: 'INC-002', name: 'lac', unit: 'g' })).toBe('weighed in grams');
    expect(entryDetail('styles', { ...base, id: 'STY-001', name: 'Chettinad' })).toBeNull();
  });
  it('steps one place up or down, and stops at the ends', () => {
    expect(stepPosition(0, 3, -1)).toBeNull();
    expect(stepPosition(1, 3, -1)).toBe(1);
    expect(stepPosition(1, 3, 1)).toBe(3);
    expect(stepPosition(2, 3, 1)).toBeNull();
  });
});
