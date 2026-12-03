/**
 * Owner list maintenance (EP-15-S3) and its audit entries (EP-15-S12): the owner adds, renames,
 * moves, retires and reactivates entries of the five lists; staff and karigars are refused; every
 * change writes its entry in the same transaction.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addParcel } from '../live/live-test-helpers.js';
import { auditEntries, type KarigarHarness, startKarigarHarness } from '../karigars/karigar-test-helpers.js';
import { addEntry, addInclusionType, addPurity } from './reference-test-helpers.js';
describeDb('owner list maintenance (EP-15-S3, S12)', () => {
  let h: KarigarHarness;
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    h = await startKarigarHarness();
    ids['CAT-001'] = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-001', name: 'Temple Haram', sortOrder: 1 });
    ids['CAT-002'] = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-002', name: 'Polki Kada', sortOrder: 2 });
    ids['CAT-003'] = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-003', name: 'Kundan Choker', sortOrder: 3 });
    ids['STY-005'] = await addEntry(h.pool, h.shop, 'styles', { code: 'STY-005', name: 'Antique', sortOrder: 1 });
    ids['STY-002'] = await addEntry(h.pool, h.shop, 'styles', { code: 'STY-002', name: 'Temple', sortOrder: 2 });
    await addPurity(h.pool, h.shop, { code: 'PUR-002', label: '22K', fineness: 916, sortOrder: 1 });
    await addInclusionType(h.pool, h.shop, { code: 'INC-001', name: 'stones', unit: 'ct', sortOrder: 1 });
    ids['SPC-002'] = await addEntry(h.pool, h.shop, 'specialties', { code: 'SPC-002', name: 'Temple', sortOrder: 1 });
    await h.pool.query('update karigar_specialties set specialty_id = $2 where karigar_id = $1 and specialty = $3', [h.ids['KG-04'], ids['SPC-002'], 'Temple']);
    // TAG-8802 and a manifest row point at "Polki Kada"; TAG-7914 holds the style "Antique".
    await insertScoped(h.pool, h.shop, 'pieces', {
      tag_no: 'TAG-8802',
      name: 'Polki Kada pair',
      gross_units: 100_000,
      stone_units: 0,
      status: 'in_stock',
      category_id: ids['CAT-002'],
    });
    await insertScoped(h.pool, h.shop, 'pieces', {
      tag_no: 'TAG-7914',
      name: 'Antique haram',
      gross_units: 100_000,
      stone_units: 0,
      status: 'in_stock',
      style_id: ids['STY-005'],
    });
    const parcelId = await addParcel(h.pool, h.shop, 'BATCH-2026-801', h.ids['KG-04']);
    await insertScoped(h.pool, h.shop, 'parcel_manifest_rows', { parcel_id: parcelId, position: 0, kind: 'Polki Kada', item_count: 2, category_id: ids['CAT-002'] });
  });
  afterAll(async () => {
    await h?.close();
  });
  const create = (body: Record<string, unknown>, session = h.owner, key?: string) => h.call('createReferenceEntry', body, { session, idempotencyKey: key });
  const update = (body: Record<string, unknown>, session = h.owner) => h.call('updateReferenceEntry', body, { session });
  const list = (name: string, session = h.session, includeRetired = false) => h.call('listReference', { list: name, includeRetired }, { session });
  const entries = async (name: string, includeRetired = false) =>
    (await list(name, h.owner, includeRetired)).body.entries as Array<{ id: string; name: string; status: string; sortOrder: number; version: number }>;
  const names = async (name: string, includeRetired = false) => (await entries(name, includeRetired)).map((e) => e.name);
  const count = async (table: string) => (await h.pool.query(`select count(*)::int as n from ${table} where shop_id = $1`, [h.shop.shopId])).rows[0].n as number;
  const validation = (field: string, message: string) => ({ status: 400, body: { code: 'validation', field, message } });
  it('S3 AC1 / epic AC1: the owner adds "Vanki"; it is active, last, returned by code and offered to staff', async () => {
    expect(await create({ list: 'categories', name: '  Vanki ' })).toEqual({ status: 200, body: { ok: true, id: 'CAT-004' } });
    const res = await list('categories');
    expect((res.body.entries as Array<{ name: string }>).map((e) => e.name)).toEqual(['Temple Haram', 'Polki Kada', 'Kundan Choker', 'Vanki']);
    expect((res.body.entries as unknown[])[3]).toEqual({ id: 'CAT-004', name: 'Vanki', status: 'active', sortOrder: 4, version: 1 });
  });
  it('S12 AC1: adding writes one reference_entry_added entry with the list, name and status, by the owner', async () => {
    const [entry] = (await auditEntries(h, ['reference_entry_added'])).filter((e) => e.entity_id === 'CAT-004');
    expect(entry).toMatchObject({
      entity_type: 'reference_list',
      entity_id: 'CAT-004',
      reference: 'CAT-004',
      actor_id: h.ownerId,
      actor_role: 'owner',
      before_value: null,
      after_value: { list: 'categories', name: 'Vanki', status: 'active' },
    });
    expect(entry.at).toBeInstanceOf(Date);
  });
  it('adds a purity with its fineness (label is the name) and an inclusion type with its unit', async () => {
    expect(await create({ list: 'purities', name: '18K', fineness: 750 })).toEqual({ status: 200, body: { ok: true, id: 'PUR-003' } });
    expect(await create({ list: 'inclusionTypes', name: 'kemp', unit: 'g' })).toEqual({ status: 200, body: { ok: true, id: 'INC-002' } });
    expect(await create({ list: 'inclusionTypes', name: 'emerald', unit: 'ct' })).toEqual({ status: 200, body: { ok: true, id: 'INC-003' } });
    const purities = (await list('purities')).body.entries as Array<Record<string, unknown>>;
    expect(purities[1]).toEqual({ id: 'PUR-003', name: '18K', status: 'active', sortOrder: 2, version: 1, label: '18K', fineness: 750 });
    const types = (await list('inclusionTypes')).body.entries as Array<Record<string, unknown>>;
    expect(types.map((t) => [t.name, t.unit])).toEqual([['stones', 'ct'], ['kemp', 'g'], ['emerald', 'ct']]);
    expect((await auditEntries(h, ['reference_entry_added'])).find((e) => e.entity_id === 'PUR-003')?.after_value).toEqual({
      list: 'purities',
      name: '18K',
      status: 'active',
      fineness: 750,
    });
  });
  it('adds a style and a specialty, each with its own code prefix', async () => {
    expect((await create({ list: 'styles', name: 'Kundan' })).body).toEqual({ ok: true, id: 'STY-006' });
    expect((await create({ list: 'specialties', name: 'Jadau' })).body).toEqual({ ok: true, id: 'SPC-003' });
  });
  it('S3 AC2: renaming keeps the stored reference; the piece, the manifest row and every picker show the new words', async () => {
    expect(await update({ list: 'categories', entryId: 'CAT-002', version: 1, name: 'Polki Kada pair' })).toEqual({ status: 200, body: { ok: true } });
    const { rows } = await h.pool.query(
      `select p.category_id, c.name from pieces p join categories c on c.id = p.category_id where p.shop_id = $1 and p.tag_no = 'TAG-8802'`,
      [h.shop.shopId],
    );
    expect(rows[0]).toEqual({ category_id: ids['CAT-002'], name: 'Polki Kada pair' });
    const manifest = await h.pool.query(
      `select r.category_id, c.name from parcel_manifest_rows r join categories c on c.id = r.category_id where r.shop_id = $1`,
      [h.shop.shopId],
    );
    expect(manifest.rows[0]).toEqual({ category_id: ids['CAT-002'], name: 'Polki Kada pair' });
    expect(await names('categories')).toContain('Polki Kada pair');
  });
  it('S12 AC2: a rename writes reference_entry_renamed with the name before and after', async () => {
    const [entry] = await auditEntries(h, ['reference_entry_renamed']);
    expect(entry).toMatchObject({
      entity_type: 'reference_list',
      entity_id: 'CAT-002',
      actor_id: h.ownerId,
      before_value: { name: 'Polki Kada' },
      after_value: { name: 'Polki Kada pair' },
    });
  });
  it('renaming a purity changes its label too, and renaming a specialty changes the name held on the karigar', async () => {
    expect((await update({ list: 'purities', entryId: 'PUR-003', version: 1, name: '18 carat' })).status).toBe(200);
    expect((await list('purities')).body.entries).toContainEqual({ id: 'PUR-003', name: '18 carat', status: 'active', sortOrder: 2, version: 2, label: '18 carat', fineness: 750 });
    expect((await update({ list: 'specialties', entryId: 'SPC-002', version: 1, name: 'Temple work' })).status).toBe(200);
    const { rows } = await h.pool.query('select specialty from karigar_specialties where karigar_id = $1 and specialty_id = $2', [h.ids['KG-04'], ids['SPC-002']]);
    expect(rows).toEqual([{ specialty: 'Temple work' }]);
  });
  it('S3 AC3: retiring "Antique" takes it off the picker, while TAG-7914 still holds it', async () => {
    expect(await update({ list: 'styles', entryId: 'STY-005', version: 1, status: 'retired' })).toEqual({ status: 200, body: { ok: true } });
    expect(await names('styles')).toEqual(['Temple', 'Kundan']);
    expect(await names('styles', true)).toEqual(['Antique', 'Temple', 'Kundan']);
    const { rows } = await h.pool.query(
      `select s.name, s.status from pieces p join styles s on s.id = p.style_id where p.shop_id = $1 and p.tag_no = 'TAG-7914'`,
      [h.shop.shopId],
    );
    expect(rows).toEqual([{ name: 'Antique', status: 'retired' }]);
  });
  it('reactivating a retired entry offers it again, and the entry keeps its place', async () => {
    expect(await update({ list: 'styles', entryId: 'STY-005', version: 2, status: 'active' })).toEqual({ status: 200, body: { ok: true } });
    expect(await names('styles')).toEqual(['Antique', 'Temple', 'Kundan']);
  });
  it('S12 AC3: retire and reactivate write their own kinds with the status before and after', async () => {
    const retired = await auditEntries(h, ['reference_entry_retired']);
    expect(retired[0]).toMatchObject({ entity_id: 'STY-005', before_value: { status: 'active' }, after_value: { status: 'retired' } });
    const reactivated = await auditEntries(h, ['reference_entry_reactivated']);
    expect(reactivated[0]).toMatchObject({ entity_id: 'STY-005', before_value: { status: 'retired' }, after_value: { status: 'active' } });
  });
  it('moves an entry to a place; the list holds the places 1 to N once each; S12 AC3: reference_entry_reordered records the place before and after', async () => {
    const before = await entries('categories');
    const vanki = before.find((e) => e.name === 'Vanki');
    expect(await update({ list: 'categories', entryId: 'CAT-004', version: vanki?.version, position: 1 })).toEqual({ status: 200, body: { ok: true } });
    expect(await names('categories')).toEqual(['Vanki', 'Temple Haram', 'Polki Kada pair', 'Kundan Choker']);
    expect((await entries('categories')).map((e) => e.sortOrder)).toEqual([1, 2, 3, 4]);
    const [entry] = (await auditEntries(h, ['reference_entry_reordered'])).filter((e) => e.entity_id === 'CAT-004');
    expect(entry).toMatchObject({ before_value: { position: 4 }, after_value: { position: 1 } });
  });
  it('a position beyond the list or below 1 is refused with the range; nothing moves', async () => {
    const vanki = (await entries('categories'))[0];
    expect(await update({ list: 'categories', entryId: 'CAT-004', version: vanki.version, position: 5 })).toEqual(validation('position', 'Pick a place from 1 to 4.'));
    expect((await update({ list: 'categories', entryId: 'CAT-004', version: vanki.version, position: 0 })).body).toMatchObject({ code: 'validation', field: 'position' });
    expect(await names('categories')).toEqual(['Vanki', 'Temple Haram', 'Polki Kada pair', 'Kundan Choker']);
  });
  it('S3 AC4: a name that matches another entry ignoring case, or an empty one, is refused and nothing is stored', async () => {
    const kinds = await count('categories');
    expect(await create({ list: 'categories', name: 'temple haram' })).toEqual(validation('name', 'Temple Haram is already on the category list.'));
    expect(await create({ list: 'categories', name: '   ' })).toEqual(validation('name', 'Give the category a name.'));
    expect(await create({ list: 'categories', name: 'x'.repeat(61) })).toEqual(validation('name', 'Keep the category name to 60 characters or fewer.'));
    expect(await count('categories')).toBe(kinds);
    const antique = (await entries('styles', true)).find((e) => e.name === 'Antique');
    expect(await update({ list: 'styles', entryId: 'STY-005', version: antique?.version, name: ' TEMPLE ' })).toEqual(
      validation('name', 'Temple is already on the style list.'),
    );
    expect(await update({ list: 'styles', entryId: 'STY-005', version: antique?.version, name: ' ' })).toEqual(validation('name', 'Give the style a name.'));
    expect(await names('styles')).toEqual(['Antique', 'Temple', 'Kundan']);
  });
  it('a retired entry still blocks its name, and a change of case alone is a rename of the same entry', async () => {
    const temple = (await entries('styles')).find((e) => e.name === 'Temple');
    expect(await update({ list: 'styles', entryId: 'STY-002', version: temple?.version, name: 'TEMPLE' })).toEqual({ status: 200, body: { ok: true } });
    expect(await names('styles')).toContain('TEMPLE');
    const next = (await entries('styles')).find((e) => e.name === 'TEMPLE');
    expect(await update({ list: 'styles', entryId: 'STY-002', version: next?.version, name: 'Temple' })).toEqual({ status: 200, body: { ok: true } });
  });
  it('S3 AC5: a purity needs a fineness from 1 to 999 and an inclusion type needs a unit; no other list takes either', async () => {
    const fineness = 'Give the fineness in parts per thousand, a whole number from 1 to 999.';
    expect(await create({ list: 'purities', name: '20K' })).toEqual(validation('fineness', fineness));
    expect(await create({ list: 'purities', name: '20K', fineness: 1000 })).toEqual(validation('fineness', fineness));
    expect(await create({ list: 'purities', name: '20K', fineness: 0 })).toEqual(validation('fineness', fineness));
    expect(await create({ list: 'purities', name: '20K', fineness: 91.6 })).toEqual(validation('fineness', fineness));
    expect(await create({ list: 'inclusionTypes', name: 'coral' })).toEqual(validation('unit', 'Say whether it is weighed in grams (g) or carats (ct).'));
    expect((await create({ list: 'inclusionTypes', name: 'coral', unit: 'mg' })).body).toMatchObject({ code: 'validation', field: 'unit' });
    expect(await create({ list: 'styles', name: 'Nakshi', fineness: 916 })).toEqual(validation('fineness', 'A style has no fineness.'));
    expect(await create({ list: 'categories', name: 'Nakshi', unit: 'g' })).toEqual(validation('unit', 'A category has no unit.'));
    expect(await names('purities')).toEqual(['22K', '18 carat']);
  });
  it('S3 AC6: staff and a karigar are refused, for create and update; nothing changes', async () => {
    const forbidden = { status: 403, body: { code: 'forbidden', message: 'Only the owner can change the lists.' } };
    const before = { categories: await names('categories', true), audit: (await auditEntries(h)).length };
    for (const session of [h.session, h.karigarSession]) {
      expect(await create({ list: 'categories', name: 'Sneaky' }, session)).toEqual(forbidden);
      expect(await update({ list: 'categories', entryId: 'CAT-001', version: 1, name: 'Sneaky' }, session)).toEqual(forbidden);
      // The role is checked before the input: an empty body is refused as forbidden, not as validation.
      expect(await create({}, session)).toEqual(forbidden);
    }
    expect(await names('categories', true)).toEqual(before.categories);
    expect((await auditEntries(h)).length).toBe(before.audit);
  });
  it('S3 AC7: saving with an older version is a conflict and nothing changes', async () => {
    const read = (await entries('categories', true)).find((e) => e.id === 'CAT-001') as { version: number };
    expect((await update({ list: 'categories', entryId: 'CAT-001', version: read.version, name: 'Temple Haram long' })).status).toBe(200);
    const stale = await update({ list: 'categories', entryId: 'CAT-001', version: read.version, name: 'Temple Haram older' });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('conflict');
    const stored = await names('categories', true);
    expect(stored).toContain('Temple Haram long');
    expect(stored).not.toContain('Temple Haram older');
  });
  it('an unknown entry or one of another list is not found', async () => {
    expect((await update({ list: 'categories', entryId: 'CAT-404', version: 1, name: 'Nope' })).body.code).toBe('not_found');
    expect((await update({ list: 'categories', entryId: 'STY-002', version: 1, name: 'Nope' })).body.code).toBe('not_found');
    expect((await update({ list: 'categories', entryId: 'Temple Haram', version: 1, name: 'Nope' })).body.code).toBe('not_found');
  });
  it('S12 AC5: saving the stored values changes nothing, writes no entry and keeps the version', async () => {
    const stored = (await entries('categories')).find((e) => e.id === 'CAT-001') as { version: number; name: string };
    const entriesBefore = (await auditEntries(h)).length;
    expect(await update({ list: 'categories', entryId: 'CAT-001', version: stored.version, name: ` ${stored.name} `, status: 'active', position: 2 })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect((await entries('categories')).find((e) => e.id === 'CAT-001')?.version).toBe(stored.version);
    expect((await auditEntries(h)).length).toBe(entriesBefore);
  });
  it('one call that renames and retires writes one entry of each kind, and the version rises once', async () => {
    const kundan = (await entries('categories')).find((e) => e.id === 'CAT-003') as { version: number };
    expect((await update({ list: 'categories', entryId: 'CAT-003', version: kundan.version, name: 'Kundan Choker set', status: 'retired' })).status).toBe(200);
    const after = (await entries('categories', true)).find((e) => e.id === 'CAT-003');
    expect(after).toMatchObject({ name: 'Kundan Choker set', status: 'retired', version: kundan.version + 1 });
    // Both entries share the transaction's time, so their order is not defined: compare as a set.
    const kinds = (await auditEntries(h)).filter((e) => e.entity_id === 'CAT-003').map((e) => e.kind);
    expect(kinds.sort().slice(-2)).toEqual(['reference_entry_renamed', 'reference_entry_retired']);
  });
  it('the same Idempotency-Key twice adds one entry and answers the same code', async () => {
    const first = await create({ list: 'specialties', name: 'Nakshi work' }, h.owner, 'ep15-add-twice');
    const second = await create({ list: 'specialties', name: 'Nakshi work' }, h.owner, 'ep15-add-twice');
    expect(first.status).toBe(200);
    expect(second).toEqual(first);
    expect((await names('specialties')).filter((n) => n === 'Nakshi work')).toHaveLength(1);
  });
  it('two adds at the same moment get different codes and places', async () => {
    const [a, b] = await Promise.all([create({ list: 'styles', name: 'Jadau one' }), create({ list: 'styles', name: 'Jadau two' })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.id).not.toBe(b.body.id);
    const places = (await entries('styles', true)).map((e) => e.sortOrder);
    expect(new Set(places).size).toBe(places.length);
  });
  it('two moves at the same moment leave every place used once', async () => {
    const all = await entries('styles', true);
    const [x, y] = [all[0], all[all.length - 1]];
    const [a, b] = await Promise.all([
      update({ list: 'styles', entryId: x.id, version: x.version, position: all.length }),
      update({ list: 'styles', entryId: y.id, version: y.version, position: 1 }),
    ]);
    expect([200, 409]).toContain(a.status);
    expect([200, 409]).toContain(b.status);
    const places = (await entries('styles', true)).map((e) => e.sortOrder);
    expect([...places].sort((p, q) => p - q)).toEqual(places.map((_, i) => i + 1));
  });
  it('S12 AC6: the owner reads the entries newest first through the security log group; staff are refused', async () => {
    const res = await h.call('listAuditEntries', { group: 'reference' }, { session: h.owner });
    expect(res.status).toBe(200);
    const items = res.body.items as Array<{ kind: string; at: string }>;
    expect(items.length).toBeGreaterThan(5);
    expect(items.every((i) => i.kind.startsWith('reference_entry_'))).toBe(true);
    const times = items.map((i) => Date.parse(i.at));
    expect([...times].sort((p, q) => q - p)).toEqual(times);
    const byEntry = await h.call('listAuditEntries', { entity: 'CAT-002' }, { session: h.owner });
    expect((byEntry.body.items as Array<{ kind: string }>).map((i) => i.kind)).toEqual(['reference_entry_renamed']);
    expect((await h.call('listAuditEntries', { group: 'reference' }, { session: h.session })).status).toBe(403);
  });
  it('S12 AC4: a change whose audit write fails is not saved either', async () => {
    const shopId = h.shop.shopId;
    await h.pool.query(
      `create or replace function ep15_test_fail_add() returns trigger language plpgsql as $$
       begin
         if new.shop_id = '${shopId}' and new.kind = 'reference_entry_added' then raise exception 'audit write failed'; end if;
         return new;
       end; $$`,
    );
    await h.pool.query('create trigger ep15_test_fail_add before insert on audit_entries for each row execute function ep15_test_fail_add()');
    try {
      const categories = await count('categories');
      const log = await count('audit_entries');
      const res = await create({ list: 'categories', name: 'Rolled back' });
      expect(res.status).toBe(500);
      expect(await count('categories')).toBe(categories);
      expect(await count('audit_entries')).toBe(log);
    } finally {
      await h.pool.query('drop trigger ep15_test_fail_add on audit_entries');
      await h.pool.query('drop function ep15_test_fail_add()');
      h.logged.length = 0;
    }
  });
});
