/**
 * EP-15: the optional sub-type on a tag. It must be a sub-type of the chosen category and active;
 * a retired one stays on the piece that holds it; a re-tag without one clears it. A tag saved
 * without a sub-type is stored as before. A retired category on the parcel's manifest can still be tagged.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addEntry, addSubType } from '../reference/reference-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { KINDS, newParcelShop, type ParcelShop, pieceVersion, saveTag, TAG_9108, weighedParcel } from './parcel-test-helpers.js';
describeDb('EP-15 the sub-type of a tag', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const validation = (field: string, message: string) => ({ status: 400, body: { code: 'validation', field, message } });
  /** A weighed parcel and sub-types: SUB-001 Light and SUB-003 Old (retired) of the haram kind, SUB-002 Light of the choker kind. */
  async function setup() {
    const s = await newParcelShop(h);
    const categoryOf = async (code: string) =>
      (await h.pool.query<{ id: string }>('select id from categories where shop_id = $1 and code = $2', [s.shop.shopId, code])).rows[0].id;
    await addSubType(h.pool, s.shop, await categoryOf(KINDS.haram.code), { code: 'SUB-001', name: 'Light' });
    await addSubType(h.pool, s.shop, await categoryOf(KINDS.choker.code), { code: 'SUB-002', name: 'Light' });
    await addSubType(h.pool, s.shop, await categoryOf(KINDS.haram.code), { code: 'SUB-003', name: 'Old', status: 'retired' });
    await weighedParcel(h, s);
    return s;
  }
  const stored = async (s: ParcelShop) =>
    (
      await h.pool.query<{ code: string | null }>(
        `select t.code from pieces p left join category_sub_types t on t.id = p.sub_type_id where p.shop_id = $1 and p.tag_no = 'TAG-9108'`,
        [s.shop.shopId],
      )
    ).rows.map((r) => r.code);
  const retag = async (s: ParcelShop, body: Record<string, unknown> = {}) =>
    h.call('updateTag', { ...TAG_9108, ...body, version: await pieceVersion(h, s, 'TAG-9108') }, { session: s.staff });
  it('a tag without a sub-type is stored with none, and a tag with one of its category stores it and reads back with its name', async () => {
    const s = await setup();
    expect((await saveTag(h, s)).status).toBe(200);
    expect(await stored(s)).toEqual([null]);
    expect((await retag(s, { subTypeId: 'SUB-001' })).status).toBe(200);
    expect(await stored(s)).toEqual(['SUB-001']);
    const read = await h.call('readParcel', { parcelId: 'BATCH-2026-044' }, { session: s.staff });
    expect((read.body.parcel as { pieces: Array<Record<string, unknown>> }).pieces[0]).toMatchObject({ subTypeId: 'SUB-001', subType: 'Light' });
    const piece = await h.call('readPiece', { tagNo: 'TAG-9108' }, { session: s.staff });
    expect(piece.body.piece).toMatchObject({ kind: KINDS.haram.name, subType: 'Light' });
  });
  it('a sub-type of another category is refused and nothing is stored', async () => {
    const s = await setup();
    expect(await saveTag(h, s, { subTypeId: 'SUB-002' })).toEqual(
      validation('subTypeId', 'Pick a sub-type of the chosen category, or leave it empty.'),
    );
    expect(await saveTag(h, s, { subTypeId: 'SUB-099' })).toEqual(validation('subTypeId', 'Pick a sub-type from the list.'));
    expect(await stored(s)).toEqual([]);
  });
  it('a retired sub-type is refused on a new piece but kept on the piece that holds it', async () => {
    const s = await setup();
    expect(await saveTag(h, s, { subTypeId: 'SUB-003' })).toEqual(validation('subTypeId', 'Old is no longer on the sub-type list.'));
    expect(await stored(s)).toEqual([]);
    expect((await saveTag(h, s, { subTypeId: 'SUB-001' })).status).toBe(200);
    await h.pool.query(`update category_sub_types set status = 'retired' where shop_id = $1 and code = 'SUB-001'`, [s.shop.shopId]);
    expect((await retag(s, { subTypeId: 'SUB-001', name: 'Renamed haram' })).status).toBe(200);
    expect(await stored(s)).toEqual(['SUB-001']);
  });
  it('a re-tag without a sub-type clears it, and a re-tag to another category refuses the old sub-type', async () => {
    const s = await setup();
    expect((await saveTag(h, s, { subTypeId: 'SUB-001' })).status).toBe(200);
    expect(await retag(s, { kindId: KINDS.choker.code, subTypeId: 'SUB-001' })).toEqual(
      validation('subTypeId', 'Pick a sub-type of the chosen category, or leave it empty.'),
    );
    expect((await retag(s)).status).toBe(200);
    expect(await stored(s)).toEqual([null]);
  });
  it('a kind retired after the parcel was listed can still be tagged on that parcel, and a retired kind off the manifest is refused', async () => {
    const s = await setup();
    await h.pool.query(`update categories set status = 'retired' where shop_id = $1 and code = $2`, [s.shop.shopId, KINDS.haram.code]);
    expect((await saveTag(h, s)).status).toBe(200);
    expect(await stored(s)).toEqual([null]);
    await addEntry(h.pool, s.shop, 'categories', { code: 'CAT-090', name: 'Old kind', status: 'retired' });
    expect(await saveTag(h, s, { tagNo: 'TAG-9109', kindId: 'CAT-090' })).toEqual(validation('kindId', 'Old kind is no longer on the category list.'));
  });
});
