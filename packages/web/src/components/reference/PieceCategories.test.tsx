import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { createSubTypeAction, updateSubTypeAction } from './reference-admin';
import { PieceCategories } from './PieceCategories';
import { referenceQuery, subTypeQuery } from './ReferencePicker';
const entry = (id: string, name: string, sortOrder: number, extra: Record<string, unknown> = {}) => ({ id, name, status: 'active', sortOrder, version: 3, ...extra });
const sub = (id: string, categoryId: string, name: string, sortOrder: number, extra: Record<string, unknown> = {}) => ({ id, categoryId, name, status: 'active', sortOrder, version: 2, ...extra });
const categories = [entry('CAT-001', 'Chettinad', 1), entry('CAT-005', 'Nakas', 2), entry('CAT-006', 'Old kada', 3, { status: 'retired' })];
const subTypes = [sub('SUB-001', 'CAT-005', 'Light', 1), sub('SUB-002', 'CAT-005', 'Exclusive', 2), sub('SUB-003', 'CAT-005', 'Kundan', 3, { status: 'retired' })];
async function cache() {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('listReference', () => ok({ ok: true, entries: categories }));
  fake.on('listSubTypes', () => ok({ ok: true, entries: subTypes }));
  queries.subscribe(referenceQuery('categories'), () => {});
  queries.subscribe(subTypeQuery(), () => {});
  await flush();
  return { fake, queries };
}
describe('owner piece categories (EP-15)', () => {
  it('shows the owner each category with its sub-types and the controls, a retired one marked', async () => {
    const { queries } = await cache();
    const html = renderAs('Sanjay Seth', 'owner', <PieceCategories />, { queries });
    expect(html).toContain('Piece categories');
    expect(html.indexOf('Chettinad')).toBeLessThan(html.indexOf('Nakas'));
    expect(html.indexOf('Nakas')).toBeLessThan(html.indexOf('Light'));
    for (const label of ['Rename Nakas', 'Retire Nakas', 'Rename Light', 'Retire Exclusive', 'Reactivate Kundan', 'Reactivate Old kada']) expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain('Add a category');
    expect(html).toContain('Sub-type of Nakas');
    expect(html).toContain('Sub-type of Chettinad');
    expect(html).not.toContain('Sub-type of Old kada');
    expect(html).toContain('No sub-types.');
    // Moves stay inside the category: the first sub-type cannot move up, the last cannot move down.
    expect(html).toMatch(/<button[^>]*aria-label="Move Light up"[^>]*disabled/);
    expect(html).not.toMatch(/<button[^>]*aria-label="Move Exclusive up"[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*aria-label="Move Kundan down"[^>]*disabled/);
  });
  it('shows staff and a karigar nothing', async () => {
    const { queries } = await cache();
    for (const role of ['staff', 'karigar'] as const) expect(renderAs('Rajesh Verma', role, <PieceCategories />, { queries })).toBe('');
  });
  it('a sub-type rename and a retire send the version read, and the sub-type list is read again', async () => {
    const { fake, queries } = await cache();
    fake.on('updateSubType', () => ok({ ok: true }));
    const controller = createActionController({ def: updateSubTypeAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect(await controller.run({ subTypeId: 'SUB-001', version: 2, name: 'Lite' })).toMatchObject({ ok: true });
    expect(await controller.run({ subTypeId: 'SUB-002', version: 2, status: 'retired' })).toMatchObject({ ok: true });
    expect(fake.callsOf('updateSubType').map((c) => c.input)).toEqual([
      { subTypeId: 'SUB-001', version: 2, name: 'Lite' },
      { subTypeId: 'SUB-002', version: 2, status: 'retired' },
    ]);
    expect(fake.callsOf('listSubTypes').length).toBeGreaterThan(1);
  });
  it('adding a sub-type sends the category code and name, and the list is read again', async () => {
    const { fake, queries } = await cache();
    fake.on('createSubType', () => ok({ ok: true, id: 'SUB-013' }));
    const controller = createActionController({ def: createSubTypeAction, api: fake.api, queries, newKey: () => 'k-2' });
    expect(await controller.run({ categoryId: 'CAT-001', name: 'Antique' })).toMatchObject({ ok: true, data: { id: 'SUB-013' } });
    expect(fake.callsOf('createSubType')[0].input).toEqual({ categoryId: 'CAT-001', name: 'Antique' });
    expect(fake.callsOf('listSubTypes').length).toBeGreaterThan(1);
  });
});
