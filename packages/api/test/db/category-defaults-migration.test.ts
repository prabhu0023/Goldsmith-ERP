import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { nextCode } from '../../src/db/codes.js';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { addParcel } from '../live/live-test-helpers.js';
import { addKarigar, addPiece, createTempDatabase, describeDb, newShop } from './db-test-helpers.js';
const REAL = fileURLToPath(new URL('../../migrations/', import.meta.url));
const DEFAULTS = '20261212T0904_ep15_category_sub_types.sql';
describeDb('category sub-types and default categories migration (EP-15, a shop that already has pieces)', () => {
  let db: { url: string; drop(): Promise<void> };
  let pool: pg.Pool;
  let before: string;
  beforeEach(async () => {
    db = await createTempDatabase();
    pool = createPool(db.url, 2);
    // Every real migration except this one: the database as it was before the categories were configurable.
    before = mkdtempSync(join(tmpdir(), 'gs-before-category-defaults-'));
    for (const file of readdirSync(REAL)) if (file !== DEFAULTS) copyFileSync(join(REAL, file), join(before, file));
    await migrate(pool, before);
  });
  afterEach(async () => {
    await pool.end();
    await db.drop();
    rmSync(before, { recursive: true, force: true });
  });
  const categories = async (shopId: string) =>
    (await pool.query<{ code: string; name: string }>('select code, name from categories where shop_id = $1 order by sort_order', [shopId])).rows;
  async function shopWithKinds() {
    const shop = await newShop(pool);
    const nakas = await addPiece(pool, shop, 'TAG-1');
    const haram = await addPiece(pool, shop, 'TAG-2');
    await pool.query(`update pieces set kind = ' nakas ' where id = $1`, [nakas]);
    await pool.query(`update pieces set kind = 'Temple Haram' where id = $1`, [haram]);
    const parcelId = await addParcel(pool, shop, 'BATCH-1', await addKarigar(pool, shop));
    await pool.query(
      `insert into parcel_manifest_rows (shop_id, parcel_id, position, kind, item_count) values ($1, $2, 0, 'Nakas', 2), ($1, $2, 1, 'Temple Haram', 1)`,
      [shop.shopId, parcelId],
    );
    return shop;
  }
  it('adds the five default categories once with their sub-types, maps an exact kind and leaves every other kind alone', async () => {
    const shop = await shopWithKinds();
    const pieceVersions = (await pool.query('select tag_no, version from pieces where shop_id = $1 order by tag_no', [shop.shopId])).rows;
    const { applied } = await migrate(pool, REAL);
    expect(applied.map((m) => m.file)).toEqual([DEFAULTS]);
    expect((await categories(shop.shopId)).map((c) => `${c.code} ${c.name}`)).toEqual([
      'CAT-001 Chettinad',
      'CAT-002 Semi Nakas',
      'CAT-003 E.F',
      'CAT-004 Cash',
      'CAT-005 Nakas',
    ]);
    const subTypes = await pool.query<{ category: string; names: string; codes: string }>(
      `select c.name as category, string_agg(s.name, ', ' order by s.sort_order) as names, string_agg(s.code, ', ' order by s.sort_order) as codes
         from categories c join category_sub_types s on s.category_id = c.id where c.shop_id = $1 group by c.name, c.sort_order order by c.sort_order`,
      [shop.shopId],
    );
    expect(subTypes.rows).toEqual([
      { category: 'Semi Nakas', names: 'Light, Exclusive, Kundan', codes: 'SUB-001, SUB-002, SUB-003' },
      { category: 'E.F', names: 'Light, Exclusive, Kundan', codes: 'SUB-004, SUB-005, SUB-006' },
      { category: 'Cash', names: 'Light, Exclusive, Kundan', codes: 'SUB-007, SUB-008, SUB-009' },
      { category: 'Nakas', names: 'Light, Exclusive, Kundan', codes: 'SUB-010, SUB-011, SUB-012' },
    ]);
    const mapped = await pool.query(
      `select p.tag_no, p.kind, c.name as category from pieces p left join categories c on c.id = p.category_id where p.shop_id = $1 order by p.tag_no`,
      [shop.shopId],
    );
    expect(mapped.rows).toEqual([
      { tag_no: 'TAG-1', kind: ' nakas ', category: 'Nakas' },
      { tag_no: 'TAG-2', kind: 'Temple Haram', category: null },
    ]);
    const rows = await pool.query(
      `select m.kind, c.name as category from parcel_manifest_rows m left join categories c on c.id = m.category_id where m.shop_id = $1 order by m.position`,
      [shop.shopId],
    );
    expect(rows.rows).toEqual([
      { kind: 'Nakas', category: 'Nakas' },
      { kind: 'Temple Haram', category: null },
    ]);
    // Mapping a piece is not an edit of it.
    expect((await pool.query('select tag_no, version from pieces where shop_id = $1 order by tag_no', [shop.shopId])).rows).toEqual(pieceVersions);
    // The bump trigger is back on.
    await pool.query(`update pieces set name = 'Renamed' where shop_id = $1 and tag_no = 'TAG-2'`, [shop.shopId]);
    expect((await pool.query(`select version from pieces where shop_id = $1 and tag_no = 'TAG-2'`, [shop.shopId])).rows[0].version).toBe(
      pieceVersions[1].version + 1,
    );
  });
  it('keeps the counters in step, so the next category and sub-type the owner adds get the next free code', async () => {
    const shop = await shopWithKinds();
    await migrate(pool, REAL);
    expect(await nextCode(pool, shop, { table: 'categories', prefix: 'CAT' })).toBe('CAT-006');
    expect(await nextCode(pool, shop, { table: 'category_sub_types', prefix: 'SUB' })).toBe('SUB-013');
  });
  it('reuses a category the shop already has under a default name, appends the rest after the shop\'s own, and leaves a category with a code in use alone', async () => {
    const shop = await newShop(pool);
    await pool.query(
      `insert into categories (shop_id, code, name, sort_order) values ($1, 'CAT-001', 'Temple Haram', 1), ($1, 'CAT-002', ' CASH ', 2)`,
      [shop.shopId],
    );
    await addPiece(pool, shop, 'TAG-1').then((id) => pool.query(`update pieces set kind = 'cash' where id = $1`, [id]));
    await migrate(pool, REAL);
    expect((await categories(shop.shopId)).map((c) => `${c.code} ${c.name}`)).toEqual([
      'CAT-001 Temple Haram',
      'CAT-002  CASH ',
      'CAT-003 Chettinad',
      'CAT-004 Semi Nakas',
      'CAT-005 E.F',
      'CAT-006 Nakas',
    ]);
    const cash = await pool.query(
      `select s.name from category_sub_types s join categories c on c.id = s.category_id where c.shop_id = $1 and c.code = 'CAT-002' order by s.sort_order`,
      [shop.shopId],
    );
    expect(cash.rows.map((r) => r.name)).toEqual(['Light', 'Exclusive', 'Kundan']);
    expect((await pool.query(`select c.code from pieces p join categories c on c.id = p.category_id where p.shop_id = $1`, [shop.shopId])).rows).toEqual([
      { code: 'CAT-002' },
    ]);
  });
});
