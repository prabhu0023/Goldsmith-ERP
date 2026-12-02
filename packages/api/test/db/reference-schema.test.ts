import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, columnsOf, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';
describeDb('reference list schema (EP-15-S1, S6, S7, S10)', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  const LISTS = ['categories', 'styles', 'purities', 'inclusion_types', 'specialties'];
  it('AC1: each list has id, name, status, an integer sort order, created at and a version starting at 1', async () => {
    const shop = await newShop(pool);
    for (const table of LISTS) {
      const columns = await columnsOf(pool, table);
      for (const name of ['id', 'shop_id', 'code', 'name', 'status', 'sort_order', 'created_at', 'version']) {
        expect(columns, `${table}.${name}`).toHaveProperty(name);
      }
      expect(columns.sort_order.type, table).toBe('integer');
      expect(columns.version.type, table).toBe('integer');
      const extra =
        table === 'purities' ? ", label, fineness) values ($1, 'X-1', 'Test', 'active', 1, 'T', 500" :
        table === 'inclusion_types' ? ", unit) values ($1, 'X-1', 'Test', 'active', 1, 'g'" :
        ") values ($1, 'X-1', 'Test', 'active', 1";
      const { rows } = await pool.query(`insert into ${table} (shop_id, code, name, status, sort_order${extra}) returning version`, [shop.shopId]);
      expect(rows[0].version, table).toBe(1);
      await expectPgError(
        pool.query(`update ${table} set status = 'deleted' where shop_id = $1`, [shop.shopId]),
        '23514',
      );
      await pool.query(`update ${table} set status = 'retired' where shop_id = $1`, [shop.shopId]);
      expect((await pool.query(`select version from ${table} where shop_id = $1`, [shop.shopId])).rows[0].version).toBe(2);
    }
  });
  it('AC2: a purity has a label and an integer fineness between 1 and 999', async () => {
    const { shopId } = await newShop(pool);
    const columns = await columnsOf(pool, 'purities');
    expect(columns.label.nullable).toBe(false);
    expect(columns.fineness.type).toBe('integer');
    const add = (code: string, fineness: unknown) =>
      pool.query(`insert into purities (shop_id, code, name, label, fineness, sort_order) values ($1, $2, $2, $2, $3, 1)`, [shopId, code, fineness]);
    await expectPgError(add('PUR-A', 0), '23514');
    await expectPgError(add('PUR-B', 1000), '23514');
    await expectPgError(add('PUR-C', 91.6), '22P02');
    await add('PUR-D', 916);
  });
  it('AC3: an inclusion type unit is g or ct only', async () => {
    const { shopId } = await newShop(pool);
    const add = (code: string, unit: string) =>
      pool.query(`insert into inclusion_types (shop_id, code, name, unit, sort_order) values ($1, $2, $2, $3, 1)`, [shopId, code, unit]);
    await expectPgError(add('INC-A', 'mg'), '23514');
    await add('INC-B', 'g');
    await add('INC-C', 'ct');
  });
  it('AC4: names are unique per list after trimming and ignoring case, per shop', async () => {
    const { shopId } = await newShop(pool);
    const add = (id: string, code: string, name: string) =>
      pool.query(`insert into categories (shop_id, code, name, sort_order) values ($1, $2, $3, 1)`, [id, code, name]);
    await add(shopId, 'CAT-001', 'Temple Haram');
    await expectPgError(add(shopId, 'CAT-002', 'temple haram'), '23505');
    await expectPgError(add(shopId, 'CAT-003', ' Temple Haram '), '23505');
    await expectPgError(add(shopId, 'CAT-001', 'Kasu Mala'), '23505');
    await expectPgError(add(shopId, 'CAT-004', '  '), '23514');
    const other = await newShop(pool);
    await add(other.shopId, 'CAT-001', 'Temple Haram');
  });
  it('AC5: the records hold references to the lists beside the kept free text', async () => {
    const expected: Record<string, string[]> = {
      pieces: ['category_id', 'style_id', 'purity_id', 'design_id', 'kind', 'style', 'purity'],
      parcel_manifest_rows: ['category_id', 'kind'],
      order_copies: ['category_id', 'style_id', 'purity_id', 'purity'],
      lead_items: ['style_id', 'style', 'design_id'],
      karigar_specialties: ['specialty_id', 'specialty'],
    };
    for (const [table, names] of Object.entries(expected)) {
      const columns = await columnsOf(pool, table);
      for (const name of names) expect(columns, `${table}.${name}`).toHaveProperty(name);
      for (const name of names.filter((n) => n.endsWith('_id'))) expect(columns[name].nullable, `${table}.${name}`).toBe(true);
    }
  });
  it('a reference must point at an entry of the same shop', async () => {
    const shop = await newShop(pool);
    const other = await newShop(pool);
    const { rows } = await pool.query(`insert into styles (shop_id, code, name, sort_order) values ($1, 'STY-001', 'Kundan', 1) returning id`, [
      other.shopId,
    ]);
    const piece = await addPiece(pool, shop, 'TAG-1');
    await expectPgError(pool.query('update pieces set style_id = $2 where id = $1', [piece, rows[0].id]), '23503');
  });
  it('S6: tag_format holds the decided pattern only and a counter that is never negative', async () => {
    const { shopId } = await newShop(pool);
    await expectPgError(pool.query(`insert into tag_format (shop_id, pattern, last_number) values ($1, 'TAG-NNNN', 1)`, [shopId]), '23514');
    await expectPgError(pool.query('insert into tag_format (shop_id, last_number) values ($1, -1)', [shopId]), '23514');
    await pool.query('insert into tag_format (shop_id, last_number) values ($1, 9404)', [shopId]);
    const { rows } = await pool.query('select pattern, last_number, version from tag_format where shop_id = $1', [shopId]);
    expect(rows[0]).toEqual({ pattern: 'TAG-MMYY-NNNN', last_number: 9404, version: 1 });
  });
  it('S7: the unique index refuses a second TAG-8841 in the shop, whatever the status', async () => {
    const shop = await newShop(pool);
    const id = await addPiece(pool, shop, 'TAG-8841');
    await pool.query(`update pieces set status = 'billed' where id = $1`, [id]);
    await expectPgError(addPiece(pool, shop, 'TAG-8841'), '23505');
  });
  it('Q3: a HUID is unique per shop and a piece may have none', async () => {
    const shop = await newShop(pool);
    await addPiece(pool, shop, 'TAG-1', { huid: '9X82K1' });
    await expectPgError(addPiece(pool, shop, 'TAG-2', { huid: '9X82K1' }), '23505');
    await addPiece(pool, shop, 'TAG-3');
    await addPiece(pool, shop, 'TAG-4');
  });
  it('S10: a design has no weight column and a design image points at a stored file', async () => {
    const designs = await columnsOf(pool, 'designs');
    expect(Object.keys(designs).filter((c) => /units|weight|gross|net|stone/.test(c))).toEqual([]);
    for (const name of ['code', 'name', 'category_id', 'style_id', 'maker_karigar_id', 'status', 'version']) expect(designs).toHaveProperty(name);
    expect(designs.maker_karigar_id.nullable).toBe(true);
    const images = await columnsOf(pool, 'design_images');
    for (const name of ['design_id', 'position', 'file_id']) expect(images).toHaveProperty(name);
  });
});
