/**
 * The piece lifecycle schema (EP-22-S1): six states, prevStatus only and always on a stopped
 * piece, integer weights with pure gold computed on read, no hold column, the transitions table
 * and the stock list indexes. S1 AC4 (the prototype seed) is in seed.test.ts.
 */
import { unitsToGrams } from '@goldsmith/shared';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, columnsOf, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';

describeDb('piece lifecycle schema (EP-22-S1)', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool.end();
  });

  it('S1 AC1: status accepts only the six states; held is rejected by the check constraint', async () => {
    const shop = await newShop(pool);
    const id = await addPiece(pool, shop, 'TAG-8841');
    for (const status of ['draft', 'with_owner', 'in_stock', 'scrapped']) {
      await pool.query('update pieces set status = $2 where id = $1', [id, status]);
    }
    // Billed is accepted too; the database freezes it afterwards (EP-26-S10), so it gets a piece of its own.
    const sold = await addPiece(pool, shop, 'TAG-8842');
    await pool.query(`update pieces set status = 'billed' where id = $1`, [sold]);
    await pool.query(`update pieces set status = 'stopped', prev_status = 'in_stock' where id = $1`, [id]);
    await expectPgError(pool.query(`update pieces set status = 'held', prev_status = null where id = $1`, [id]), '23514');
    await expectPgError(
      pool.query(
        `insert into pieces (shop_id, location_id, tag_no, name, gross_units, stone_units, status)
         values ($1, $2, 'TAG-HELD', 'Held piece', 486500, 70600, 'held')`,
        [shop.shopId, shop.locationId],
      ),
      '23514',
    );
  });

  it('S1 AC2: TAG-8841 stores 486500 and 70600, pure gold 41.5900 g is computed on read and the value is null', async () => {
    const shop = await newShop(pool);
    const id = await addPiece(pool, shop, 'TAG-8841', { grossUnits: 486500, stoneUnits: 70600 });
    const { rows } = await pool.query(
      'select gross_units::int as gross, stone_units::int as stone, value_inr from pieces where id = $1',
      [id],
    );
    expect(rows[0]).toEqual({ gross: 486500, stone: 70600, value_inr: null });
    expect(unitsToGrams(rows[0].gross - rows[0].stone)).toBe('41.5900');
    const cols = await columnsOf(pool, 'pieces');
    for (const stored of ['net_units', 'pure_units', 'pure_gold_units']) expect(cols).not.toHaveProperty(stored);
  });

  it('S1 AC3: no hold column on pieces; piece_state_transitions has piece, from, to, actor, at, reason and operation', async () => {
    const cols = Object.keys(await columnsOf(pool, 'pieces'));
    expect(cols.filter((c) => /held|hold/.test(c))).toEqual([]);
    for (const c of ['status', 'prev_status', 'in_stock_at', 'sold_at', 'stock_out_id', 'value_inr', 'version', 'location_id']) {
      expect(cols).toContain(c);
    }
    const transitions = await columnsOf(pool, 'piece_state_transitions');
    expect(Object.keys(transitions).sort()).toEqual(
      [
        'id',
        'shop_id',
        'piece_id',
        'from_status',
        'to_status',
        'prev_status',
        'actor_user_id',
        'actor_name',
        'at',
        'reason',
        'operation',
        'stock_out_id',
      ].sort(),
    );
    expect(transitions.at).toMatchObject({ type: 'timestamp with time zone', nullable: false });
    expect(transitions.from_status.nullable).toBe(false);
    expect(transitions.operation.nullable).toBe(false);
  });

  it('S1 AC5: a stopped piece with no prevStatus is rejected, and so is a prevStatus on any other state', async () => {
    const shop = await newShop(pool);
    const id = await addPiece(pool, shop, 'TAG-8802');
    await expectPgError(pool.query(`update pieces set status = 'stopped' where id = $1`, [id]), '23514');
    await expectPgError(pool.query(`update pieces set status = 'stopped', prev_status = 'stopped' where id = $1`, [id]), '23514');
    await expectPgError(pool.query(`update pieces set prev_status = 'in_stock' where id = $1`, [id]), '23514');
    await pool.query(`update pieces set status = 'stopped', prev_status = 'in_stock' where id = $1`, [id]);
    await expectPgError(pool.query(`update pieces set prev_status = null where id = $1`, [id]), '23514');
  });

  it('S1 AC6: a piece in stock carries the location "Main shop"', async () => {
    const shop = await newShop(pool);
    const id = await addPiece(pool, shop, 'TAG-8841');
    const { rows } = await pool.query('select l.name from pieces p join locations l on l.id = p.location_id where p.id = $1', [id]);
    expect(rows).toEqual([{ name: 'Main shop' }]);
  });

  it('S1 rule: the stock list indexes exist, and a transition row needs a known state, operation name and piece of its shop', async () => {
    const { rows } = await pool.query<{ indexname: string }>(
      `select indexname from pg_indexes where schemaname = 'public' and tablename in ('pieces', 'piece_state_transitions')`,
    );
    const names = rows.map((r) => r.indexname);
    for (const index of [
      'pieces_shop_status',
      'pieces_shop_status_in_stock_at',
      'pieces_shop_lower_huid',
      'pieces_shop_status_sold_at',
      'pieces_shop_huid',
      'pieces_shop_design',
      'pieces_shop_id_tag_no_key',
      'piece_state_transitions_piece',
    ]) {
      expect(names).toContain(index);
    }
    const shop = await newShop(pool);
    const other = await newShop(pool);
    const id = await addPiece(pool, shop, 'TAG-8841');
    const insert = (shopId: string, from: string, to: string, operation: string) =>
      pool.query(
        `insert into piece_state_transitions (shop_id, piece_id, from_status, to_status, actor_name, at, operation)
         values ($1, $2, $3, $4, 'Test', now(), $5)`,
        [shopId, id, from, to, operation],
      );
    await insert(shop.shopId, 'in_stock', 'billed', 'stock_out');
    await expectPgError(insert(shop.shopId, 'in_stock', 'held', 'stock_out'), '23514');
    await expectPgError(insert(shop.shopId, 'in_stock', 'billed', 'Stock-Out'), '23514');
    await expectPgError(insert(other.shopId, 'in_stock', 'billed', 'stock_out'), '23503');
  });
});
