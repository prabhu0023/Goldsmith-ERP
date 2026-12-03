/**
 * Karigar specialties are checked against the EP-15 specialty list (EP-16-S1 AC3, EP-16-S3,
 * FU-028): a name must be an active entry, matched ignoring case, and the saved row keeps the
 * entry it came from. A retired entry the karigar already holds stays valid.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addEntry, addSpecialtyList } from '../reference/reference-test-helpers.js';
import { auditEntries, type KarigarHarness, karigarCount, karigarRow, startKarigarHarness, validation } from './karigar-test-helpers.js';
describeDb('karigar specialties against the list (EP-16-S1 AC3, S3, FU-028)', () => {
  let h: KarigarHarness;
  let list: Record<string, string>;
  beforeAll(async () => {
    h = await startKarigarHarness();
    list = await addSpecialtyList(h.pool, h.shop);
    await addEntry(h.pool, h.shop, 'specialties', { code: 'SPC-008', name: 'Nakshi', status: 'retired' });
  });
  afterAll(async () => {
    await h?.close();
  });
  const NEW = { name: 'Ravi Achari', phone: '98400 60606', email: 'ravi@example.com', wastageBp: 90 };
  const onboard = (specialties: string[], over: Record<string, unknown> = {}) => h.asOwner('onboardKarigar', { ...NEW, specialties, ...over });
  const savedRows = async (code: string) =>
    (
      await h.pool.query(
        `select s.specialty, s.specialty_id from karigar_specialties s join karigars k on k.id = s.karigar_id
          where k.shop_id = $1 and k.code = $2 order by s.position`,
        [h.shop.shopId, code],
      )
    ).rows;
  it('refuses a name that is not on the list, and stores nothing', async () => {
    const before = await karigarCount(h);
    expect(await onboard(['Temple', 'Filigree'])).toEqual(validation('specialties', 'Pick a specialty from the list.'));
    expect(await karigarCount(h)).toBe(before);
  });
  it('stores the list entry and its spelling when the name is typed in another case or with spaces', async () => {
    const res = await onboard(['  kundan ', 'TEMPLE', 'Kundan']);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'KG-05' } });
    expect(await savedRows('KG-05')).toEqual([
      { specialty: 'Kundan', specialty_id: list.Kundan },
      { specialty: 'Temple', specialty_id: list.Temple },
    ]);
    expect((await auditEntries(h, ['karigar_onboarded']))[0].after_value).toMatchObject({ specialties: ['Kundan', 'Temple'] });
  });
  it('refuses a retired entry for a new karigar: "Nakshi is no longer on the specialty list."', async () => {
    expect(await onboard(['Nakshi'], { phone: '98400 70707' })).toEqual(validation('specialties', 'Nakshi is no longer on the specialty list.'));
  });
  it('an edit fills specialty_id, and refuses a name that is not on the list with nothing changed', async () => {
    const kg = await karigarRow(h, 'KG-01');
    const details = (specialties: string[], version: number) => ({
      karigarId: 'KG-01',
      version,
      name: kg.name,
      phone: kg.phone,
      email: kg.email,
      workshopLocation: kg.workshop_location ?? undefined,
      specialties,
    });
    expect(await h.asOwner('updateKarigarDetails', details(['Chettinad', 'Gold plating'], kg.version))).toEqual(
      validation('specialties', 'Pick a specialty from the list.'),
    );
    expect((await karigarRow(h, 'KG-01')).version).toBe(kg.version);
    expect((await h.asOwner('updateKarigarDetails', details(['Chettinad', 'jadau'], kg.version))).status).toBe(200);
    expect(await savedRows('KG-01')).toEqual([
      { specialty: 'Chettinad', specialty_id: list.Chettinad },
      { specialty: 'Jadau', specialty_id: list.Jadau },
    ]);
  });
  it('a retired entry the karigar already holds stays valid on an edit, but cannot be added to another karigar', async () => {
    await h.pool.query(`update specialties set status = 'retired' where shop_id = $1 and code = 'SPC-001'`, [h.shop.shopId]);
    const kg = await karigarRow(h, 'KG-01');
    const details = (karigarId: string, version: number, specialties: string[], from: typeof kg) => ({
      karigarId,
      version,
      name: from.name,
      phone: from.phone,
      email: from.email,
      workshopLocation: from.workshop_location ?? undefined,
      specialties,
    });
    expect((await h.asOwner('updateKarigarDetails', details('KG-01', kg.version, ['Chettinad', 'Temple'], kg))).status).toBe(200);
    expect((await karigarRow(h, 'KG-01')).specialties).toEqual(['Chettinad', 'Temple']);
    const other = await karigarRow(h, 'KG-02');
    expect(await h.asOwner('updateKarigarDetails', details('KG-02', other.version, ['Chettinad'], other))).toEqual(
      validation('specialties', 'Chettinad is no longer on the specialty list.'),
    );
  });
});
