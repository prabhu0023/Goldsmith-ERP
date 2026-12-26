import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { nextCode } from '../../src/db/codes.js';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { createTempDatabase, describeDb, expectPgError, newShop, type TestShop } from './db-test-helpers.js';
const REAL = fileURLToPath(new URL('../../migrations/', import.meta.url));
const TERMS = '20261225T1711_customer_terms.sql';
const TOUCH_CATEGORIES = [
  'Light weight semi Nakas',
  'Light weight semi Nakas with casting',
  'Semi Nakas',
  'Semi Nakas Special',
  'Semi Nakas With EF',
  'Chettinad',
  'Nakas',
  'Deep Nakas',
  'E.F',
  'Cash',
];
describeDb('customer terms migration (business name, GSTIN, add-ons, stone rates, the categories)', () => {
  let db: { url: string; drop(): Promise<void> };
  let pool: pg.Pool;
  let before: string;
  beforeEach(async () => {
    db = await createTempDatabase();
    pool = createPool(db.url, 2);
    // Every real migration before this one: the database as it was before customer terms.
    before = mkdtempSync(join(tmpdir(), 'gs-before-customer-terms-'));
    for (const file of readdirSync(REAL)) if (file < TERMS) copyFileSync(join(REAL, file), join(before, file));
    await migrate(pool, before);
  });
  afterEach(async () => {
    await pool.end();
    await db.drop();
    rmSync(before, { recursive: true, force: true });
  });
  const one = async (sql: string, values: unknown[]): Promise<string> => (await pool.query<{ id: string }>(sql, values)).rows[0].id;
  const categories = async (shop: TestShop) =>
    (await pool.query<{ code: string; name: string; status: string }>('select code, name, status from categories where shop_id = $1 order by sort_order', [shop.shopId]))
      .rows;
  const listCounts = async (shop: TestShop) =>
    (
      await pool.query(
        `select (select count(*)::int from purities where shop_id = $1) as purities,
                (select count(*)::int from inclusion_types where shop_id = $1) as inclusion_types,
                (select count(*)::int from styles where shop_id = $1) as styles,
                (select count(*)::int from set_types where shop_id = $1) as set_types,
                (select count(*)::int from category_sub_types where shop_id = $1) as sub_types`,
        [shop.shopId],
      )
    ).rows[0];
  const addCustomer = (shop: TestShop, code: string) =>
    one(`insert into customers (shop_id, code, name, phone, customer_group) values ($1, $2, 'Mrs Nair', $3, 'Regular') returning id`, [
      shop.shopId,
      code,
      `+9198401${code.slice(-4)}`,
    ]);
  async function shopWithCategories() {
    const shop = await newShop(pool);
    const semi = await one(`insert into categories (shop_id, code, name, sort_order) values ($1, 'CAT-001', 'Semi Nakas', 1) returning id`, [shop.shopId]);
    await pool.query(`insert into categories (shop_id, code, name, sort_order) values ($1, 'CAT-002', 'Temple Haram', 2)`, [shop.shopId]);
    await pool.query(`insert into categories (shop_id, code, name, status, sort_order) values ($1, 'CAT-003', ' cash ', 'retired', 3)`, [shop.shopId]);
    await pool.query(`insert into category_sub_types (shop_id, category_id, code, name, sort_order) values ($1, $2, 'SUB-001', 'Light', 1)`, [shop.shopId, semi]);
    await pool.query(`insert into code_counters (shop_id, prefix, last_value) values ($1, 'CAT', 3), ($1, 'SUB', 1)`, [shop.shopId]);
    return shop;
  }
  it('adds the ten names once to a shop with some of them, after its own entries, and keeps what was there', async () => {
    const shop = await shopWithCategories();
    const { applied } = await migrate(pool, REAL);
    // This file is the first one applied; later migrations are applied after it.
    expect(applied.map((m) => m.file)[0]).toBe(TERMS);
    expect((await categories(shop)).map((c) => `${c.code} ${c.name}`)).toEqual([
      'CAT-001 Semi Nakas',
      'CAT-002 Temple Haram',
      'CAT-003  cash ',
      'CAT-004 Light weight semi Nakas',
      'CAT-005 Light weight semi Nakas with casting',
      'CAT-006 Semi Nakas Special',
      'CAT-007 Semi Nakas With EF',
      'CAT-008 Chettinad',
      'CAT-009 Nakas',
      'CAT-010 Deep Nakas',
      'CAT-011 E.F',
    ]);
    expect((await categories(shop))[2].status).toBe('retired');
    expect((await pool.query('select name from category_sub_types where shop_id = $1', [shop.shopId])).rows).toEqual([{ name: 'Light' }]);
    expect(await nextCode(pool, shop, { table: 'categories', prefix: 'CAT' })).toBe('CAT-012');
    expect(await nextCode(pool, shop, { table: 'category_sub_types', prefix: 'SUB' })).toBe('SUB-002');
  });
  it('gives a shop with no categories all ten as a flat list, and every shop the same, and adds no other list entry', async () => {
    const empty = await newShop(pool);
    const other = await shopWithCategories();
    const own = await listCounts(other);
    await migrate(pool, REAL);
    expect((await categories(empty)).map((c) => `${c.code} ${c.name}`)).toEqual(TOUCH_CATEGORIES.map((name, i) => `CAT-${String(i + 1).padStart(3, '0')} ${name}`));
    expect((await categories(empty)).every((c) => c.status === 'active')).toBe(true);
    expect(await listCounts(empty)).toEqual({ purities: 0, inclusion_types: 0, styles: 0, set_types: 0, sub_types: 0 });
    expect(await listCounts(other)).toEqual(own);
    expect(await nextCode(pool, empty, { table: 'categories', prefix: 'CAT' })).toBe('CAT-011');
  });
  it('running the category step again adds nothing', async () => {
    const shop = await shopWithCategories();
    await migrate(pool, REAL);
    const first = await categories(shop);
    const sql = readFileSync(join(REAL, TERMS), 'utf8');
    await pool.query(sql.slice(sql.lastIndexOf('do $$')));
    expect(await categories(shop)).toEqual(first);
    expect((await pool.query(`select last_value from code_counters where shop_id = $1 and prefix = 'CAT'`, [shop.shopId])).rows).toEqual([{ last_value: 11 }]);
  });
  it('adds the customer columns and the two tables with their checks and composite keys', async () => {
    const shop = await newShop(pool);
    const customer = await addCustomer(shop, 'CU-801');
    await migrate(pool, REAL);
    expect((await pool.query('select business_name, gstin from customers where id = $1', [customer])).rows).toEqual([{ business_name: null, gstin: null }]);
    const category = await one(`select id from categories where shop_id = $1 and name = 'Nakas'`, [shop.shopId]);
    const stone = await one(
      `insert into inclusion_types (shop_id, code, name, unit, sort_order) values ($1, 'INC-001', 'Pearl', 'g', 1) returning id`,
      [shop.shopId],
    );
    const addOn = (bp: number, cat = category, cust = customer, shopId = shop.shopId) =>
      pool.query('insert into customer_category_addons (shop_id, customer_id, category_id, addon_bp) values ($1, $2, $3, $4)', [shopId, cust, cat, bp]);
    const rate = (paise: number, type = stone, cust = customer, shopId = shop.shopId) =>
      pool.query('insert into customer_stone_rates (shop_id, customer_id, inclusion_type_id, rate_paise) values ($1, $2, $3, $4)', [shopId, cust, type, paise]);
    await addOn(-10000);
    await expectPgError(addOn(740), '23505');
    await pool.query('delete from customer_category_addons');
    await addOn(10000);
    await pool.query('delete from customer_category_addons');
    await expectPgError(addOn(10001), '23514');
    await expectPgError(addOn(-10001), '23514');
    await rate(0);
    await expectPgError(rate(50000), '23505');
    await pool.query('delete from customer_stone_rates');
    await expectPgError(rate(-1), '23514');
    // Another shop's customer, category or stone type cannot be mixed in.
    const otherShop = await newShop(pool);
    const otherCategory = await one(`insert into categories (shop_id, code, name, sort_order) values ($1, 'CAT-001', 'Nakas', 1) returning id`, [otherShop.shopId]);
    const otherStone = await one(
      `insert into inclusion_types (shop_id, code, name, unit, sort_order) values ($1, 'INC-001', 'Pearl', 'g', 1) returning id`,
      [otherShop.shopId],
    );
    await expectPgError(addOn(100, otherCategory), '23503');
    await expectPgError(rate(100, otherStone), '23503');
  });
  it('accepts the customer_terms_changed audit kind and keeps the kinds that were already allowed', async () => {
    const shop = await newShop(pool);
    await migrate(pool, REAL);
    let seq = 0;
    const entry = (kind: string) =>
      pool.query(
        `insert into audit_entries (shop_id, code, actor_name, actor_role, kind, summary, entity_type, entity_id)
         values ($1, $2, 'System', 'system', $3, 'x', 'customer', 'CU-001')`,
        [shop.shopId, `AU-CT${++seq}`, kind],
      );
    for (const kind of ['customer_terms_changed', 'set_sold', 'customer_edited', 'approval_created']) await entry(kind);
    await expectPgError(entry('customer_terms_nonsense'), '23514');
  });
});
