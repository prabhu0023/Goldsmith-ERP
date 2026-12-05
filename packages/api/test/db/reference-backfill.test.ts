import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { addKarigar, addPiece, createTempDatabase, describeDb, newShop } from './db-test-helpers.js';
const REAL = fileURLToPath(new URL('../../migrations/', import.meta.url));
const BACKFILL = '20261205T1307_ep15_backfill_reference_lists.sql';
describeDb('reference lists backfill (EP-15-S2, a shop seeded before the lists existed)', () => {
  let db: { url: string; drop(): Promise<void> };
  let pool: pg.Pool;
  let before: string;
  beforeEach(async () => {
    db = await createTempDatabase();
    pool = createPool(db.url, 2);
    // Every real migration except the backfill: the database as it was when the shop was seeded.
    before = mkdtempSync(join(tmpdir(), 'gs-before-backfill-'));
    for (const file of readdirSync(REAL)) if (file !== BACKFILL) copyFileSync(join(REAL, file), join(before, file));
    await migrate(pool, before);
  });
  afterEach(async () => {
    await pool.end();
    await db.drop();
    rmSync(before, { recursive: true, force: true });
  });
  const names = async (table: string, shopId: string) =>
    (await pool.query<{ code: string; name: string }>(`select code, name from ${table} where shop_id = $1 order by sort_order`, [shopId])).rows;
  it('fills the purity, style, specialty and category lists of a shop with none, and leaves a filled list alone', async () => {
    const shop = await newShop(pool);
    const piece = await addPiece(pool, shop, 'TAG-1');
    await pool.query(`update pieces set kind = 'Haram', style = 'Nakshi' where id = $1`, [piece]);
    const karigarId = await addKarigar(pool, shop);
    await pool.query(`insert into karigar_specialties (shop_id, karigar_id, position, specialty) values ($1, $2, 0, ' kundan ')`, [shop.shopId, karigarId]);
    const other = await newShop(pool, 'Other shop');
    await pool.query(`insert into purities (shop_id, code, name, label, fineness, sort_order) values ($1, 'PUR-001', '20K', '20K', 833, 1)`, [other.shopId]);
    expect(await names('purities', shop.shopId)).toEqual([]);

    const { applied } = await migrate(pool, REAL);
    expect(applied.map((m) => m.file)).toEqual([BACKFILL]);

    expect((await names('purities', shop.shopId)).map((e) => `${e.code} ${e.name}`)).toEqual(['PUR-001 24K', 'PUR-002 22K', 'PUR-003 18K', 'PUR-004 14K']);
    expect((await pool.query(`select fineness from purities where shop_id = $1 and code = 'PUR-002'`, [shop.shopId])).rows[0].fineness).toBe(916);
    const styles = await names('styles', shop.shopId);
    expect(styles.map((e) => e.name)).toEqual(['Chettinad', 'Temple', 'Kundan', 'Polki', 'Antique', 'Jadau', 'Meenakari', 'Nakshi']);
    expect(styles[0].code).toBe('STY-001');
    expect((await names('specialties', shop.shopId)).map((e) => e.name)).toHaveLength(7);
    expect(await names('categories', shop.shopId)).toEqual([{ code: 'CAT-001', name: 'Haram' }]);
    expect((await pool.query(`select s.name from karigar_specialties ks join specialties s on s.id = ks.specialty_id where ks.shop_id = $1`, [shop.shopId])).rows).toEqual([
      { name: 'Kundan' },
    ]);
    expect((await names('purities', other.shopId)).map((e) => e.name)).toEqual(['20K']);
    expect((await pool.query('select count(*)::int as n from inclusion_types')).rows[0].n).toBe(0);
  });
});
