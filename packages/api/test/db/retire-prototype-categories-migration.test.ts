import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { addParcel } from '../live/live-test-helpers.js';
import { addKarigar, addPiece, createTempDatabase, describeDb, newShop } from './db-test-helpers.js';
const REAL = fileURLToPath(new URL('../../migrations/', import.meta.url));
const RETIRE = '20261212T0938_retire_prototype_categories.sql';
describeDb('retire the prototype categories migration (EP-15, a shop that holds them)', () => {
  let db: { url: string; drop(): Promise<void> };
  let pool: pg.Pool;
  let before: string;
  beforeEach(async () => {
    db = await createTempDatabase();
    pool = createPool(db.url, 2);
    before = mkdtempSync(join(tmpdir(), 'gs-before-retire-categories-'));
    for (const file of readdirSync(REAL)) if (file !== RETIRE) copyFileSync(join(REAL, file), join(before, file));
    await migrate(pool, before);
  });
  afterEach(async () => {
    await pool.end();
    await db.drop();
    rmSync(before, { recursive: true, force: true });
  });
  const statuses = async (shopId: string) =>
    (await pool.query<{ name: string; status: string }>('select name, status from categories where shop_id = $1 order by sort_order', [shopId])).rows;
  it('retires the eleven prototype names, keeps the owner\'s five and any other name active, and changes no piece or manifest row', async () => {
    const shop = await newShop(pool);
    const names = ['Chettinad', 'Temple Haram', ' KUNDAN CHOKER ', 'Cash', 'Chettinad Temple Haram', 'Bridal'];
    for (const [i, name] of names.entries()) {
      await pool.query(`insert into categories (shop_id, code, name, sort_order) values ($1, $2, $3, $4)`, [shop.shopId, `CAT-9${i}`, name, 20 + i]);
    }
    const haram = (await pool.query<{ id: string }>(`select id from categories where shop_id = $1 and name = 'Temple Haram'`, [shop.shopId])).rows[0].id;
    const piece = await addPiece(pool, shop, 'TAG-1');
    await pool.query(`update pieces set kind = 'Temple Haram', category_id = $2 where id = $1`, [piece, haram]);
    const parcelId = await addParcel(pool, shop, 'BATCH-1', await addKarigar(pool, shop));
    await pool.query(
      `insert into parcel_manifest_rows (shop_id, parcel_id, position, kind, category_id, item_count) values ($1, $2, 0, 'Temple Haram', $3, 2)`,
      [shop.shopId, parcelId, haram],
    );
    const pieceBefore = (await pool.query('select version, kind, category_id from pieces where id = $1', [piece])).rows;
    const other = await newShop(pool, 'Other shop');
    await pool.query(`insert into categories (shop_id, code, name, sort_order) values ($1, 'CAT-001', 'Kasu Mala', 1)`, [other.shopId]);

    const { applied } = await migrate(pool, REAL);
    expect(applied.map((m) => m.file)).toEqual([RETIRE]);

    expect(await statuses(shop.shopId)).toEqual([
      { name: 'Chettinad', status: 'active' },
      { name: 'Temple Haram', status: 'retired' },
      { name: ' KUNDAN CHOKER ', status: 'retired' },
      { name: 'Cash', status: 'active' },
      { name: 'Chettinad Temple Haram', status: 'retired' },
      { name: 'Bridal', status: 'active' },
    ]);
    expect(await statuses(other.shopId)).toEqual([{ name: 'Kasu Mala', status: 'retired' }]);
    // Nothing is deleted and the records that hold a retired category keep it.
    expect((await pool.query('select version, kind, category_id from pieces where id = $1', [piece])).rows).toEqual(pieceBefore);
    expect((await pool.query('select kind, category_id from parcel_manifest_rows where parcel_id = $1', [parcelId])).rows).toEqual([
      { kind: 'Temple Haram', category_id: haram },
    ]);
  });
});
