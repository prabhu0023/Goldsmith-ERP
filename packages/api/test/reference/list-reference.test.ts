/** List Reference (EP-15-S1 AC6): active entries in sort order, retired on request, a karigar's own-job entries only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type KarigarHarness, seedKarigar, startKarigarHarness } from '../karigars/karigar-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { addEntry, addInclusionType, addPurity } from './reference-test-helpers.js';
describeDb('listReference (EP-15-S1 AC6)', () => {
  let h: KarigarHarness;
  beforeAll(async () => {
    h = await startKarigarHarness();
    const style = (code: string, name: string, sortOrder: number, status: 'active' | 'retired' = 'active') =>
      addEntry(h.pool, h.shop, 'styles', { code, name, sortOrder, status });
    await style('STY-001', 'Chettinad', 1);
    await style('STY-002', 'Temple', 2);
    const kundan = await style('STY-003', 'Kundan', 3);
    await style('STY-005', 'Antique', 4, 'retired');
    await style('STY-004', 'Polki', 5);
    await addPurity(h.pool, h.shop, { code: 'PUR-001', label: '24K', fineness: 999, sortOrder: 1 });
    const p22 = await addPurity(h.pool, h.shop, { code: 'PUR-002', label: '22K', fineness: 916, sortOrder: 2 });
    await addInclusionType(h.pool, h.shop, { code: 'INC-001', name: 'stones', unit: 'ct', sortOrder: 1 });
    const haram = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-001', name: 'Temple Haram', sortOrder: 1 });
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-002', name: 'Kundan Choker', sortOrder: 2 });
    const temple = await addEntry(h.pool, h.shop, 'specialties', { code: 'SPC-002', name: 'Temple', sortOrder: 2 });
    await addEntry(h.pool, h.shop, 'specialties', { code: 'SPC-001', name: 'Chettinad', sortOrder: 1 });
    await h.pool.query('update karigar_specialties set specialty_id = $2 where karigar_id = $1 and specialty = $3', [
      h.ids['KG-04'],
      temple,
      'Temple',
    ]);
    // Vijay's own job MO-2026-118 has an order copy naming Temple Haram, Kundan and 22K.
    await h.pool.query(
      `insert into order_copies (shop_id, code, job_id, karigar_id, target_gross_units, target_net_units, tolerance_units,
                                 gold_issued_units, allowance_bp, category_id, style_id, purity_id)
       select shop_id, 'OC-2026-118', id, karigar_id, 1, 1, 1, 1, 70, $2, $3, $4 from karigar_jobs where shop_id = $1 and code = 'MO-2026-118'`,
      [h.shop.shopId, haram, kundan, p22],
    );
  });
  afterAll(async () => {
    await h?.close();
  });
  const list = (body: Record<string, unknown>, session = h.session) => h.call('listReference', body, { session });
  const names = (res: { body: Record<string, unknown> }) => (res.body.entries as Array<{ name: string }>).map((e) => e.name);
  it('staff get the active styles in sort order, by code', async () => {
    const res = await list({ list: 'styles' });
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Chettinad', 'Temple', 'Kundan', 'Polki']);
    expect((res.body.entries as unknown[])[0]).toEqual({ id: 'STY-001', name: 'Chettinad', status: 'active', sortOrder: 1, version: 1 });
  });
  it('the owner asking with includeRetired also gets the retired styles with their status', async () => {
    const res = await list({ list: 'styles', includeRetired: true }, h.owner);
    expect(names(res)).toEqual(['Chettinad', 'Temple', 'Kundan', 'Antique', 'Polki']);
    expect((res.body.entries as Array<{ id: string; status: string }>).find((e) => e.id === 'STY-005')?.status).toBe('retired');
  });
  it('gives purities their label and fineness, and inclusion types their unit', async () => {
    expect((await list({ list: 'purities' })).body.entries).toEqual([
      { id: 'PUR-001', name: '24K', status: 'active', sortOrder: 1, version: 1, label: '24K', fineness: 999 },
      { id: 'PUR-002', name: '22K', status: 'active', sortOrder: 2, version: 1, label: '22K', fineness: 916 },
    ]);
    expect((await list({ list: 'inclusionTypes' })).body.entries).toEqual([
      { id: 'INC-001', name: 'stones', status: 'active', sortOrder: 1, version: 1, unit: 'ct', kundanOnly: false },
    ]);
  });
  it('a karigar gets only the entries on own jobs (EP-05-S3)', async () => {
    const k = h.karigarSession;
    expect(names(await list({ list: 'styles' }, k))).toEqual(['Kundan']);
    expect(names(await list({ list: 'categories' }, k))).toEqual(['Temple Haram']);
    expect(names(await list({ list: 'purities' }, k))).toEqual(['22K']);
    expect(names(await list({ list: 'specialties' }, k))).toEqual(['Temple']);
    expect(names(await list({ list: 'inclusionTypes' }, k))).toEqual([]);
  });
  it('a karigar with no jobs gets nothing', async () => {
    const id = await seedKarigar(h, 'KG-09', 'New Hand', '+919840090909', 70, ['Kundan'], null);
    const user = await newUser(h.pool, h.shop, { name: 'New Hand', role: 'karigar', phone: '+919840090909', karigarId: id });
    const session = await newSession(h.pool, h.shop, user);
    expect(names(await list({ list: 'categories' }, session))).toEqual([]);
  });
  describe('validation', () => {
    it('refuses an unknown list', async () => {
      const res = await list({ list: 'colours' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('validation');
    });
  });
});
