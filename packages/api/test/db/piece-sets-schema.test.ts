/**
 * The piece sets migration (20261215T1000): a piece is in at most one set, a sold set names its
 * stock-out and an open one names none, set types are unique per shop ignoring case, every foreign
 * key is shop matched, the set row's version is raised by the database, the set audit kinds are
 * accepted, and the four default set types are added to a shop that already exists.
 */
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { addPiece, createTempDatabase, describeDb, expectPgError, newShop, testPool, type TestShop } from './db-test-helpers.js';

const REAL = fileURLToPath(new URL('../../migrations/', import.meta.url));
const SETS = '20261215T1000_piece_sets.sql';
/** Builds on the sets tables, so it is held back with them. */
const SET_IMAGES = '20261215T1100_piece_set_images.sql';

describeDb('piece sets schema', () => {
  let pool: pg.Pool;
  let shop: TestShop;
  let other: TestShop;
  let owner: string;
  let seq = 0;
  beforeAll(async () => {
    pool = testPool();
    shop = await newShop(pool);
    other = await newShop(pool);
    owner = (
      await pool.query<{ id: string }>(
        `insert into users (shop_id, name, phone, email, role) values ($1, 'Sanjay Seth', '+91 90000 00077', 'sets-owner@example.com', 'owner') returning id`,
        [shop.shopId],
      )
    ).rows[0].id;
  });
  afterAll(async () => {
    await pool?.end();
  });
  const type = async (s: TestShop, name: string) =>
    (
      await pool.query<{ id: string }>(`insert into set_types (shop_id, code, name, sort_order) values ($1, $2, $3, $4) returning id`, [
        s.shopId,
        `SET-T-${String(++seq).padStart(3, '0')}`,
        name,
        seq,
      ])
    ).rows[0].id;
  const set = async (typeId: string, extra = '') =>
    (
      await pool.query<{ id: string }>(
        `insert into piece_sets (shop_id, code, name, set_type_id, created_by_id${extra ? ', status, stock_out_id, sold_at' : ''})
         values ($1, $2, 'Bridal set', $3, $4${extra ? `, ${extra}` : ''}) returning id`,
        [shop.shopId, `SET-${String(++seq).padStart(3, '0')}`, typeId, owner],
      )
    ).rows[0].id;
  const put = (s: TestShop, setId: string, pieceId: string, position = 0) =>
    pool.query(`insert into piece_set_pieces (shop_id, set_id, piece_id, position) values ($1, $2, $3, $4)`, [s.shopId, setId, pieceId, position]);

  it('a piece is in at most one set, and only once in a set', async () => {
    const t = await type(shop, 'Bridal');
    const a = await set(t);
    const b = await set(t);
    const piece = await addPiece(pool, shop, `TAG-SC${++seq}`);
    await put(shop, a, piece);
    await expectPgError(put(shop, b, piece), '23505');
    await expectPgError(put(shop, a, piece, 1), '23505');
    const second = await addPiece(pool, shop, `TAG-SC${++seq}`);
    await expectPgError(put(shop, a, second, 0), '23505');
    await put(shop, a, second, 1);
  });
  it('a set sold names its stock-out and an open set names none', async () => {
    const t = await type(shop, 'Festival');
    const so = (
      await pool.query<{ id: string }>(
        `insert into stock_outs (shop_id, code, seller_user_id, actor_user_id, billing_ref, invoice_no, at)
         values ($1, $2, $3, $3, 'REF', 'INV', now()) returning id`,
        [shop.shopId, `SO-SC${++seq}`, owner],
      )
    ).rows[0].id;
    await set(t, `'sold', '${so}', now()`);
    await expectPgError(set(t, `'sold', null, now()`), '23514');
    await expectPgError(set(t, `'open', '${so}', null`), '23514');
    await expectPgError(set(t, `'sold', '${so}', null`), '23514');
    await expectPgError(set(t, `'lost', null, null`), '23514');
  });
  it('set type names are unique per shop ignoring case and spaces; another shop may use the same name', async () => {
    await type(shop, 'Anniversary');
    await expectPgError(type(shop, '  anniversary '), '23505');
    await expectPgError(pool.query(`insert into set_types (shop_id, code, name, sort_order) values ($1, 'SET-T-900', '   ', 9)`, [shop.shopId]), '23514');
    await type(other, 'Anniversary');
  });
  it('every reference is shop matched: another shop\'s type or piece is refused', async () => {
    const mine = await type(shop, 'Gift set');
    const theirs = await type(other, 'Gift set');
    await expectPgError(set(theirs), '23503');
    const s = await set(mine);
    const foreignPiece = await addPiece(pool, other, `TAG-SC${++seq}`);
    await expectPgError(put(shop, s, foreignPiece), '23503');
    await expectPgError(put(other, s, foreignPiece), '23503');
  });
  it('the database raises the version of a set and of a set type', async () => {
    const t = await type(shop, 'Versioned');
    const s = await set(t);
    await pool.query(`update piece_sets set name = 'Renamed' where id = $1`, [s]);
    await pool.query(`update set_types set name = 'Versioned 2' where id = $1`, [t]);
    expect((await pool.query(`select version from piece_sets where id = $1`, [s])).rows[0].version).toBe(2);
    expect((await pool.query(`select version from set_types where id = $1`, [t])).rows[0].version).toBe(2);
  });
  it('the audit log accepts the set kinds and the piece_set entity type, and still refuses an unknown kind', async () => {
    const entry = (kind: string, entityType = 'piece_set') =>
      pool.query(
        `insert into audit_entries (shop_id, code, actor_id, actor_name, actor_role, kind, summary, entity_type, entity_id)
         values ($1, $2, $3, 'Sanjay Seth', 'owner', $4, 'A set change', $5, 'SET-001')`,
        [shop.shopId, `AU-SC${++seq}`, owner, kind, entityType],
      );
    for (const kind of ['set_created', 'set_piece_added', 'set_piece_removed', 'set_piece_swapped', 'set_sold']) await entry(kind);
    await expectPgError(entry('set_given_away'), '23514');
    await expectPgError(entry('set_sold', 'piece_sets'), '23514');
  });
});

describeDb('piece sets migration on a shop that already exists', () => {
  it('adds Bridal, Festival, Daily wear and Gift as SET-T-001 to SET-T-004, in that order', async () => {
    const db = await createTempDatabase();
    const pool = createPool(db.url, 2);
    const before = mkdtempSync(join(tmpdir(), 'gs-before-piece-sets-'));
    try {
      for (const file of readdirSync(REAL)) if (file !== SETS && file !== SET_IMAGES) copyFileSync(join(REAL, file), join(before, file));
      await migrate(pool, before);
      const shop = await newShop(pool);
      await migrate(pool, REAL);
      const { rows } = await pool.query(`select code, name, status, sort_order from set_types where shop_id = $1 order by sort_order`, [shop.shopId]);
      expect(rows).toEqual([
        { code: 'SET-T-001', name: 'Bridal', status: 'active', sort_order: 1 },
        { code: 'SET-T-002', name: 'Festival', status: 'active', sort_order: 2 },
        { code: 'SET-T-003', name: 'Daily wear', status: 'active', sort_order: 3 },
        { code: 'SET-T-004', name: 'Gift', status: 'active', sort_order: 4 },
      ]);
    } finally {
      await pool.end();
      await db.drop();
      rmSync(before, { recursive: true, force: true });
    }
  });
});
