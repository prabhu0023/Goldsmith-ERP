/**
 * Reference list rows for the EP-15 tests: insert entries by code and name, as the seed and the
 * owner's maintenance (EP-15-S3) would.
 */
import type pg from 'pg';
import type { TestShop } from '../db/db-test-helpers.js';
type Queryable = pg.Pool | pg.PoolClient;
export interface EntryFixture {
  code: string;
  name: string;
  status?: 'active' | 'retired';
  sortOrder?: number;
}
let sortSeq = 0;
/** Insert a category, style or specialty; returns its uuid. */
export async function addEntry(
  client: Queryable,
  shop: TestShop,
  table: 'categories' | 'styles' | 'specialties',
  entry: EntryFixture,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into ${table} (shop_id, code, name, status, sort_order) values ($1, $2, $3, $4, $5) returning id`,
    [shop.shopId, entry.code, entry.name, entry.status ?? 'active', entry.sortOrder ?? ++sortSeq],
  );
  return rows[0].id;
}
/** Insert a purity ("22K", 916); returns its uuid. */
export async function addPurity(
  client: Queryable,
  shop: TestShop,
  entry: { code: string; label: string; fineness: number; status?: 'active' | 'retired'; sortOrder?: number },
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into purities (shop_id, code, name, label, fineness, status, sort_order)
     values ($1, $2, $3, $3, $4, $5, $6) returning id`,
    [shop.shopId, entry.code, entry.label, entry.fineness, entry.status ?? 'active', entry.sortOrder ?? ++sortSeq],
  );
  return rows[0].id;
}
/** Insert an inclusion type; returns its uuid. */
export async function addInclusionType(
  client: Queryable,
  shop: TestShop,
  entry: { code: string; name: string; unit: 'g' | 'ct'; sortOrder?: number },
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into inclusion_types (shop_id, code, name, unit, sort_order) values ($1, $2, $3, $4, $5) returning id`,
    [shop.shopId, entry.code, entry.name, entry.unit, entry.sortOrder ?? ++sortSeq],
  );
  return rows[0].id;
}
/** The seven prototype specialties as SPC-001 to SPC-007, for tests that save a karigar's specialties (FU-028). */
export async function addSpecialtyList(client: Queryable, shop: TestShop): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  const names = ['Chettinad', 'Temple', 'Kundan', 'Polki', 'Antique', 'Jadau', 'Meenakari'];
  for (const [i, name] of names.entries()) {
    ids[name] = await addEntry(client, shop, 'specialties', { code: `SPC-${String(i + 1).padStart(3, '0')}`, name, sortOrder: i + 1 });
  }
  return ids;
}
/** Insert a sub-type of a category (by the category's uuid); returns its uuid. */
export async function addSubType(
  client: Queryable,
  shop: TestShop,
  categoryUuid: string,
  entry: { code: string; name: string; status?: 'active' | 'retired'; sortOrder?: number },
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into category_sub_types (shop_id, category_id, code, name, status, sort_order) values ($1, $2, $3, $4, $5, $6) returning id`,
    [shop.shopId, categoryUuid, entry.code, entry.name, entry.status ?? 'active', entry.sortOrder ?? ++sortSeq],
  );
  return rows[0].id;
}
