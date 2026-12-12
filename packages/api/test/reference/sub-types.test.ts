/**
 * Category sub-types (EP-15): the owner adds, renames, moves within the category, retires and
 * reactivates a sub-type; the same name may sit under two categories but not twice under one;
 * staff and a karigar are refused; every change writes its entry in the same transaction.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { auditEntries, type KarigarHarness, startKarigarHarness } from '../karigars/karigar-test-helpers.js';
import { addEntry } from './reference-test-helpers.js';
interface SubTypeEntry {
  id: string;
  categoryId: string;
  name: string;
  status: string;
  sortOrder: number;
  version: number;
}
describeDb('category sub-types (EP-15)', () => {
  let h: KarigarHarness;
  beforeAll(async () => {
    h = await startKarigarHarness();
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-001', name: 'Chettinad', sortOrder: 1 });
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-002', name: 'Semi Nakas', sortOrder: 2 });
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-003', name: 'Nakas', sortOrder: 3 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const create = (body: Record<string, unknown>, session = h.owner) => h.call('createSubType', body, { session });
  const update = (body: Record<string, unknown>, session = h.owner) => h.call('updateSubType', body, { session });
  const list = async (body: Record<string, unknown> = {}, session = h.owner) =>
    (await h.call('listSubTypes', body, { session })).body.entries as SubTypeEntry[];
  const named = async (categoryId: string, includeRetired = true) => (await list({ categoryId, includeRetired })).map((e) => e.name);
  const entry = async (id: string) => (await list({ includeRetired: true })).find((e) => e.id === id) as SubTypeEntry;
  const validation = (field: string, message: string) => ({ status: 400, body: { code: 'validation', field, message } });
  it('the owner adds Light, Exclusive and Kundan under Nakas; each is active, last in the category and returned by code', async () => {
    expect(await create({ categoryId: 'CAT-003', name: '  Light ' })).toEqual({ status: 200, body: { ok: true, id: 'SUB-001' } });
    expect(await create({ categoryId: 'CAT-003', name: 'Exclusive' })).toEqual({ status: 200, body: { ok: true, id: 'SUB-002' } });
    expect(await create({ categoryId: 'CAT-003', name: 'Kundan' })).toEqual({ status: 200, body: { ok: true, id: 'SUB-003' } });
    expect(await list({ categoryId: 'CAT-003' })).toEqual(
      ['Light', 'Exclusive', 'Kundan'].map((name, i) => ({ id: `SUB-00${i + 1}`, categoryId: 'CAT-003', name, status: 'active', sortOrder: i + 1, version: 1 })),
    );
    expect(await list({ categoryId: 'CAT-001' })).toEqual([]);
  });
  it('the same name in another category is allowed; the same name twice in one category is refused, ignoring case', async () => {
    expect(await create({ categoryId: 'CAT-002', name: 'Light' })).toEqual({ status: 200, body: { ok: true, id: 'SUB-004' } });
    expect(await create({ categoryId: 'CAT-003', name: ' kundan ' })).toEqual(validation('name', 'Kundan is already a sub-type of Nakas.'));
    expect(await create({ categoryId: 'CAT-003', name: '  ' })).toEqual(validation('name', 'Give the sub-type a name.'));
    expect(await create({ categoryId: 'CAT-009', name: 'Heavy' })).toEqual(validation('categoryId', 'Pick a category from the list.'));
    expect(await named('CAT-003')).toEqual(['Light', 'Exclusive', 'Kundan']);
  });
  it('a rename keeps the code and refuses a name another sub-type of the category holds', async () => {
    const light = await entry('SUB-001');
    expect(await update({ subTypeId: 'SUB-001', version: light.version, name: 'Exclusive' })).toEqual(
      validation('name', 'Exclusive is already a sub-type of Nakas.'),
    );
    expect(await update({ subTypeId: 'SUB-001', version: light.version, name: 'Lightweight' })).toEqual({ status: 200, body: { ok: true } });
    expect(await entry('SUB-001')).toMatchObject({ id: 'SUB-001', name: 'Lightweight', version: light.version + 1 });
  });
  it('moves a sub-type within its category only; another category keeps its places', async () => {
    const kundan = await entry('SUB-003');
    expect(await update({ subTypeId: 'SUB-003', version: kundan.version, position: 4 })).toEqual(validation('position', 'Pick a place from 1 to 3.'));
    expect(await update({ subTypeId: 'SUB-003', version: kundan.version, position: 1 })).toEqual({ status: 200, body: { ok: true } });
    expect(await named('CAT-003')).toEqual(['Kundan', 'Lightweight', 'Exclusive']);
    expect((await list({ categoryId: 'CAT-003' })).map((e) => e.sortOrder)).toEqual([1, 2, 3]);
    expect(await list({ categoryId: 'CAT-002' })).toMatchObject([{ id: 'SUB-004', sortOrder: 1 }]);
  });
  it('retires and reactivates: a retired sub-type leaves the active list and stays on the full one', async () => {
    const exclusive = await entry('SUB-002');
    expect(await update({ subTypeId: 'SUB-002', version: exclusive.version, status: 'retired' })).toEqual({ status: 200, body: { ok: true } });
    expect(await named('CAT-003', false)).toEqual(['Kundan', 'Lightweight']);
    expect(await entry('SUB-002')).toMatchObject({ status: 'retired' });
    expect(await create({ categoryId: 'CAT-003', name: 'exclusive' })).toEqual(validation('name', 'Exclusive is already a sub-type of Nakas.'));
    const retired = await entry('SUB-002');
    expect(await update({ subTypeId: 'SUB-002', version: retired.version, status: 'active' })).toEqual({ status: 200, body: { ok: true } });
    expect(await named('CAT-003', false)).toEqual(['Kundan', 'Lightweight', 'Exclusive']);
  });
  it('saving what is stored changes nothing and writes no entry', async () => {
    const light = await entry('SUB-001');
    const before = (await auditEntries(h)).length;
    expect(await update({ subTypeId: 'SUB-001', version: light.version, name: light.name, status: 'active', position: light.sortOrder })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(await entry('SUB-001')).toEqual(light);
    expect((await auditEntries(h)).length).toBe(before);
  });
  it('an older version is a conflict and an unknown code is not found; nothing changes', async () => {
    const light = await entry('SUB-001');
    const stale = await update({ subTypeId: 'SUB-001', version: light.version - 1, name: 'Older' });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('conflict');
    expect((await update({ subTypeId: 'SUB-099', version: 1, name: 'Nope' })).status).toBe(404);
    expect((await entry('SUB-001')).name).toBe('Lightweight');
  });
  it('staff and a karigar are refused for create and update, with the owner-only sentence; nothing changes', async () => {
    const forbidden = { status: 403, body: { code: 'forbidden', message: 'Only the owner can change the lists.' } };
    const before = { names: await named('CAT-003'), audit: (await auditEntries(h)).length };
    for (const session of [h.session, h.karigarSession]) {
      expect(await create({ categoryId: 'CAT-003', name: 'Sneaky' }, session)).toEqual(forbidden);
      expect(await update({ subTypeId: 'SUB-001', version: 1, name: 'Sneaky' }, session)).toEqual(forbidden);
    }
    expect(await named('CAT-003')).toEqual(before.names);
    expect((await auditEntries(h)).length).toBe(before.audit);
  });
  it('staff read the sub-types; a karigar does not', async () => {
    expect((await list({ categoryId: 'CAT-003' }, h.session)).length).toBe(3);
    expect((await h.call('listSubTypes', {}, { session: h.karigarSession })).status).toBe(403);
  });
  it('writes one audit entry per change, with the category and the stored words', async () => {
    const entries = (await auditEntries(h)).filter((e) => e.entity_type === 'reference_list' && e.entity_id.startsWith('SUB-'));
    const of = (kind: string, id: string) => entries.filter((e) => e.kind === kind && e.entity_id === id);
    expect(of('reference_entry_added', 'SUB-001')).toHaveLength(1);
    expect(of('reference_entry_added', 'SUB-001')[0]).toMatchObject({
      reference: 'SUB-001',
      actor_id: h.ownerId,
      actor_role: 'owner',
      before_value: null,
      after_value: { list: 'subTypes', category: 'CAT-003', name: 'Light', status: 'active' },
    });
    expect(of('reference_entry_renamed', 'SUB-001')).toHaveLength(1);
    expect(of('reference_entry_renamed', 'SUB-001')[0]).toMatchObject({ before_value: { name: 'Light' }, after_value: { name: 'Lightweight' } });
    expect(of('reference_entry_reordered', 'SUB-003')).toHaveLength(1);
    expect(of('reference_entry_reordered', 'SUB-003')[0]).toMatchObject({ before_value: { position: 3 }, after_value: { position: 1 } });
    expect(of('reference_entry_retired', 'SUB-002')).toHaveLength(1);
    expect(of('reference_entry_reactivated', 'SUB-002')).toHaveLength(1);
  });
});
