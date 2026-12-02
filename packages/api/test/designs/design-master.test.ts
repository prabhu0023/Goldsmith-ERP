/** The design master (EP-15-S10; G3 decided: made by hand by owner or staff, changed by the owner). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addStoredFile, describeDb } from '../db/db-test-helpers.js';
import { auditEntries, keysOf } from '../karigars/karigar-test-helpers.js';
import { addDesign, addDesignPiece, type DesignHarness, designUuid, startDesignHarness } from './design-test-helpers.js';
describeDb('design master (EP-15-S10)', () => {
  let h: DesignHarness;
  beforeAll(async () => {
    h = await startDesignHarness();
    const file = await addStoredFile(h.pool, h.shop, 'FILE-2026-00701');
    await h.pool.query('update stored_files set uploaded_by = $2 where id = $1', [file, h.ownerId]);
    await addStoredFile(h.pool, h.shop, 'FILE-2026-00702');
  });
  afterAll(async () => {
    await h?.close();
  });
  const create = (body: Record<string, unknown>, session = h.owner) => h.call('createDesign', body, { session });
  const update = (body: Record<string, unknown>, session = h.owner) => h.call('updateDesign', body, { session });
  const setDesign = (body: Record<string, unknown>, session = h.session) => h.call('setPieceDesign', body, { session });
  const read = (designId: string, session = h.session) => h.call('readDesign', { designId }, { session });
  const peacock = { name: ' Peacock Ruby Pendant ', categoryId: 'CAT-004', styleId: 'STY-005', makerKarigarId: 'KG-04', imageFileIds: ['FILE-2026-00701'] };
  let peacockId: string;
  it('AC1: the owner creates a design; it is active, the code is returned and the image is linked by its file id', async () => {
    const res = await create(peacock);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'DS-001' } });
    peacockId = 'DS-001';
    const design = (await read(peacockId)).body.design as Record<string, unknown>;
    expect(design).toMatchObject({
      id: 'DS-001',
      name: 'Peacock Ruby Pendant',
      category: { id: 'CAT-004', name: 'Meenakari Pendant' },
      style: { id: 'STY-005', name: 'Antique' },
      maker: { id: 'KG-04', name: 'Vijay Kumar' },
      imageFileIds: ['FILE-2026-00701'],
      status: 'active',
      version: 1,
    });
    const [entry] = await auditEntries(h, ['design_added']);
    expect(entry).toMatchObject({ entity_type: 'design', entity_id: 'DS-001', actor_id: h.ownerId, before_value: null });
    expect(entry.after_value).toMatchObject({ name: 'Peacock Ruby Pendant', categoryId: 'CAT-004', styleId: 'STY-005', status: 'active' });
  });
  it('staff may create a design too (user decision), without a maker or images', async () => {
    expect(await create({ name: 'Temple Haram long', categoryId: 'CAT-001', styleId: 'STY-002' }, h.session)).toEqual({
      status: 200,
      body: { ok: true, id: 'DS-002' },
    });
    expect((await read('DS-002')).body.design).toMatchObject({ maker: null, imageFileIds: [] });
  });
  it('refuses an empty name, an unknown maker and an image the caller may not read; nothing is stored', async () => {
    expect(await create({ ...peacock, name: '  ' })).toEqual({
      status: 400,
      body: { code: 'validation', field: 'name', message: 'Give the design a name.' },
    });
    expect(await create({ ...peacock, makerKarigarId: 'KG-99' })).toEqual({
      status: 400,
      body: { code: 'validation', field: 'makerKarigarId', message: 'Say which karigar it came from.' },
    });
    const res = await create({ ...peacock, imageFileIds: ['FILE-2026-00702'] }, h.session);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('not_found');
    const { rows } = await h.pool.query('select count(*)::int as n from designs where shop_id = $1', [h.shop.shopId]);
    expect(rows[0].n).toBe(2);
  });
  it('AC6: a retired or unknown category or style is refused (EP-15-S4)', async () => {
    expect(await create({ ...peacock, categoryId: 'CAT-006' })).toEqual({
      status: 400,
      body: { code: 'validation', field: 'categoryId', message: 'Kasu Mala is no longer on the category list.' },
    });
    expect(await create({ ...peacock, styleId: 'STY-009' })).toEqual({
      status: 400,
      body: { code: 'validation', field: 'styleId', message: 'Polki is no longer on the style list.' },
    });
    expect(await create({ ...peacock, styleId: 'STY-404' })).toEqual({
      status: 400,
      body: { code: 'validation', field: 'styleId', message: 'Pick a style from the list.' },
    });
    expect((await create({ ...peacock, categoryId: 'Meenakari Pendant' })).body).toMatchObject({ code: 'validation', field: 'categoryId' });
  });
  it('AC2: setting TAG-7914 to the design points the piece at it and leaves its own category and style unchanged', async () => {
    await addDesignPiece(h, { tagNo: 'TAG-7914', name: 'Peacock Ruby Pendant', categoryId: h.entries['CAT-001'], styleId: h.entries['STY-002'] });
    expect(await setDesign({ tagNo: 'tag-7914', designId: peacockId, version: 1 })).toEqual({ status: 200, body: { ok: true } });
    const { rows } = await h.pool.query('select design_id, category_id, style_id, version from pieces where shop_id = $1 and tag_no = $2', [
      h.shop.shopId,
      'TAG-7914',
    ]);
    expect(rows[0]).toEqual({ design_id: await designUuid(h, peacockId), category_id: h.entries['CAT-001'], style_id: h.entries['STY-002'], version: 2 });
    const [entry] = await auditEntries(h, ['piece_design_set']);
    expect(entry).toMatchObject({ entity_type: 'piece', entity_id: 'TAG-7914', before_value: { designId: null }, after_value: { designId: 'DS-001' } });
  });
  it('setting the same design again changes nothing; a stale version or an unknown piece is refused', async () => {
    expect(await setDesign({ tagNo: 'TAG-7914', designId: peacockId, version: 2 })).toEqual({ status: 200, body: { ok: true } });
    expect(await auditEntries(h, ['piece_design_set'])).toHaveLength(1);
    expect((await setDesign({ tagNo: 'TAG-7914', designId: null, version: 1 })).body.code).toBe('conflict');
    expect((await setDesign({ tagNo: 'TAG-0000', designId: peacockId, version: 1 })).body.code).toBe('not_found');
    expect((await setDesign({ tagNo: 'TAG-7914', designId: 'DS-404', version: 2 })).body.code).toBe('not_found');
  });
  it('AC3: neither the piece nor the design carries a weight from the design (BR-15-1)', async () => {
    const design = await read(peacockId);
    expect(keysOf(design.body).filter((k) => /weight|gross|stone|net|G$/.test(k))).toEqual([]);
    const piece = await h.call('readPiece', { tagNo: 'TAG-7914' }, { session: h.session });
    expect(piece.body.piece).toMatchObject({ grossG: '48.6500', stoneG: '7.0600' });
  });
  it('AC4: a rename and a retire keep the design_id on pieces, write before and after, and a retired design is refused for a new piece', async () => {
    expect(await update({ designId: peacockId, version: 1, name: 'Peacock Ruby Pendant II' })).toEqual({ status: 200, body: { ok: true } });
    const [edited] = await auditEntries(h, ['design_edited']);
    expect(edited).toMatchObject({ before_value: { name: 'Peacock Ruby Pendant' }, after_value: { name: 'Peacock Ruby Pendant II' } });
    expect(await update({ designId: peacockId, version: 2, status: 'retired' })).toEqual({ status: 200, body: { ok: true } });
    const [retired] = await auditEntries(h, ['design_retired']);
    expect(retired).toMatchObject({ before_value: { status: 'active' }, after_value: { status: 'retired' } });
    const { rows } = await h.pool.query('select design_id from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-7914']);
    expect(rows[0].design_id).toBe(await designUuid(h, peacockId));
    await addDesignPiece(h, { tagNo: 'TAG-9110' });
    expect(await setDesign({ tagNo: 'TAG-9110', designId: peacockId, version: 1 })).toEqual({
      status: 422,
      body: { code: 'rule_refused', message: 'Peacock Ruby Pendant II is retired. Pick another design.' },
    });
    expect((await h.call('listDesigns', { status: 'active' }, { session: h.session })).body.items).not.toContainEqual(
      expect.objectContaining({ id: peacockId }),
    );
  });
  it('a save of the stored values writes no entry and keeps the version; a stale version is a conflict', async () => {
    const before = (await auditEntries(h)).length;
    expect(await update({ designId: peacockId, version: 3, name: 'Peacock Ruby Pendant II', styleId: 'STY-005' })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect((await auditEntries(h)).length).toBe(before);
    expect((await read(peacockId)).body.design).toMatchObject({ version: 3 });
    expect((await update({ designId: peacockId, version: 1, name: 'Old read' })).body.code).toBe('conflict');
  });
  it('an unchanged retired category stays valid on update; changing to one is refused', async () => {
    const id = await addDesign(h, { code: 'DS-050', name: 'Kasu Mala', categoryId: 'CAT-001' });
    await h.pool.query('update designs set category_id = $2 where id = $1', [id, h.entries['CAT-006']]);
    expect(await update({ designId: 'DS-050', version: 2, categoryId: 'CAT-006', name: 'Kasu Mala short' })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect((await update({ designId: 'DS-002', version: 1, categoryId: 'CAT-006' })).body).toMatchObject({
      code: 'validation',
      message: 'Kasu Mala is no longer on the category list.',
    });
  });
  it('the owner may remove the maker and replace the images', async () => {
    expect(await update({ designId: 'DS-002', version: 1, makerKarigarId: 'KG-01', imageFileIds: ['FILE-2026-00701'] })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect((await read('DS-002')).body.design).toMatchObject({ maker: { id: 'KG-01' }, imageFileIds: ['FILE-2026-00701'] });
    expect(await update({ designId: 'DS-002', version: 2, makerKarigarId: null, imageFileIds: [] })).toEqual({ status: 200, body: { ok: true } });
    expect((await read('DS-002')).body.design).toMatchObject({ maker: null, imageFileIds: [] });
  });
  describe('AC5: permissions', () => {
    it('staff and karigars are refused Update Design in every case', async () => {
      for (const session of [h.session, h.karigarSession]) {
        expect(await update({ designId: 'DS-002', version: 3, name: 'X' }, session)).toEqual({
          status: 403,
          body: { code: 'forbidden', message: 'Only the owner can change a design.' },
        });
      }
    });
    it('a karigar is refused Create Design and Set Piece design', async () => {
      const forbidden = { status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } };
      expect(await create({ name: 'X', categoryId: 'CAT-001', styleId: 'STY-002' }, h.karigarSession)).toEqual(forbidden);
      expect(await setDesign({ tagNo: 'TAG-9110', designId: 'DS-002', version: 1 }, h.karigarSession)).toEqual(forbidden);
    });
  });
});
