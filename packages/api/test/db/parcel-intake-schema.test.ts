/**
 * EP-21-S1: the intake columns on top of the EP-02 tables. Weights are integers of 0.0001 g with
 * gross above 0 and stones from 0 to gross; net is never stored; a tray link names a weighing of
 * the piece's own parcel; a check holds its three parts with who and when, once per piece; the
 * migration carries existing ticks over as all three true and rolls back whole.
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool } from '../../src/db/connection.js';
import { listMigrationFiles, migrate } from '../../src/db/migrator.js';
import { insertScoped } from '../../src/db/shop-context.js';
import { newUser } from '../support/api-harness.js';
import {
  addKarigar,
  addPiece,
  columnsOf,
  createTempDatabase,
  describeDb,
  expectPgError,
  newShop,
  type TestShop,
  testPool,
} from './db-test-helpers.js';
const migrationsDir = new URL('../../migrations/', import.meta.url);
const THIS_MIGRATION = 'ep21_parcel_intake';
describeDb('EP-21-S1 parcel intake schema', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  const addParcel = async (shop: TestShop, code = 'BATCH-2026-044') => {
    const karigarId = await addKarigar(pool, shop, `KG-${code.slice(-3)}`);
    return (await insertScoped<{ id: string }>(pool, shop, 'parcels', { code, karigar_id: karigarId })).id;
  };
  const addScale = async (shop: TestShop) =>
    (
      await insertScoped<{ id: string }>(pool, shop, 'scales', {
        code: 'SC-BENCH',
        name: 'Bench balance',
        readability_units: 1,
        capacity_units: 6_000_000,
        status: 'active',
      })
    ).id;
  const addWeighing = async (shop: TestShop, parcelId: string, position: number, gross: number, stone: number, scaleId: string | null = null) =>
    (
      await insertScoped<{ id: string }>(pool, shop, 'parcel_weighings', {
        parcel_id: parcelId,
        position,
        label: position === 0 ? 'Whole parcel' : `Tray ${position + 1}`,
        scale_id: scaleId,
        gross_units: gross,
        stone_units: stone,
      })
    ).id;
  it('S1 AC1: the Whole parcel weighing stores 4855000 and 382000, and no net column exists', async () => {
    const shop = await newShop(pool);
    const parcelId = await addParcel(shop);
    await addWeighing(shop, parcelId, 0, 4_855_000, 382_000, await addScale(shop));
    const { rows } = await pool.query('select label, gross_units, stone_units from parcel_weighings where parcel_id = $1', [parcelId]);
    expect(rows).toEqual([{ label: 'Whole parcel', gross_units: 4_855_000, stone_units: 382_000 }]);
    const columns = Object.keys(await columnsOf(pool, 'parcel_weighings'));
    expect(columns.filter((c) => c.startsWith('net'))).toEqual([]);
  });
  it('S1 AC1 rule: a weighing or piece with gross 0 or stones above gross is refused', async () => {
    const shop = await newShop(pool);
    const parcelId = await addParcel(shop);
    await expectPgError(addWeighing(shop, parcelId, 0, 0, 0), '23514');
    await expectPgError(addWeighing(shop, parcelId, 0, 950_000, 1_200_000), '23514');
    await expectPgError(addWeighing(shop, parcelId, 0, 950_000, -1), '23514');
    await expectPgError(addPiece(pool, shop, 'TAG-1', { grossUnits: 80_000, stoneUnits: 90_000 }), '23514');
    await expectPgError(addPiece(pool, shop, 'TAG-2', { grossUnits: 0, stoneUnits: 0 }), '23514');
  });
  it('S1 AC2: TAG-9108 stores 845000, 61000, its scale, Tray 3, tagged by and at, and no value', async () => {
    const shop = await newShop(pool);
    const parcelId = await addParcel(shop);
    const scaleId = await addScale(shop);
    await addWeighing(shop, parcelId, 0, 1_000_000, 0, scaleId);
    await addWeighing(shop, parcelId, 1, 1_000_000, 0, scaleId);
    const tray3 = await addWeighing(shop, parcelId, 2, 1_000_000, 0, scaleId);
    const userId = await newUser(pool, shop, { name: 'Rajesh Verma' });
    const at = new Date('2026-11-21T10:00:00Z');
    const piece = await insertScoped<Record<string, unknown>>(pool, shop, 'pieces', {
      tag_no: 'TAG-9108',
      name: 'Chettinad Temple Nakshi Long Haram',
      gross_units: 845_000,
      stone_units: 61_000,
      scale_id: scaleId,
      status: 'draft',
      parcel_id: parcelId,
      tray_weighing_id: tray3,
      tagged_by: userId,
      tagged_by_name: 'Rajesh Verma',
      tagged_at: at,
    });
    expect(piece).toMatchObject({
      gross_units: 845_000,
      stone_units: 61_000,
      scale_id: scaleId,
      tray_weighing_id: tray3,
      tagged_by: userId,
      tagged_at: at,
      value_inr: null,
      retag_requested_by: null,
      retag_reason: null,
    });
  });
  it('S1 AC3: a check holds the three parts with user and time; a second for the same piece is refused', async () => {
    const shop = await newShop(pool);
    const parcelId = await addParcel(shop, 'BATCH-2026-043');
    const pieceId = await addPiece(pool, shop, 'TAG-9110');
    const userId = await newUser(pool, shop, { name: 'Rajesh Verma' });
    const at = new Date('2026-11-21T10:00:00Z');
    const check = (position: number) =>
      pool.query(
        `insert into parcel_qc_ticks (shop_id, parcel_id, piece_id, position, scale_agrees, hallmark, deductions,
                                      checked_by, checked_by_name, checked_at, reweigh_units)
         values ($1, $2, $3, $4, true, true, false, $5, 'Rajesh Verma', $6, 148500)`,
        [shop.shopId, parcelId, pieceId, position, userId, at],
      );
    await check(0);
    const { rows } = await pool.query('select scale_agrees, hallmark, deductions, checked_by, checked_at from parcel_qc_ticks where piece_id = $1', [
      pieceId,
    ]);
    expect(rows).toEqual([{ scale_agrees: true, hallmark: true, deductions: false, checked_by: userId, checked_at: at }]);
    const types = await columnsOf(pool, 'parcel_qc_ticks');
    for (const c of ['scale_agrees', 'hallmark', 'deductions']) expect(types[c]).toMatchObject({ type: 'boolean', nullable: false, default: null });
    await expectPgError(check(1), '23505');
  });
  it('S1 AC4: a tray link to a weighing of another parcel is refused', async () => {
    const shop = await newShop(pool);
    const own = await addParcel(shop, 'BATCH-2026-044');
    const other = await addParcel(shop, 'BATCH-2026-045');
    const otherTray = await addWeighing(shop, other, 0, 1_000_000, 0);
    await expectPgError(
      insertScoped(pool, shop, 'pieces', {
        tag_no: 'TAG-9108',
        name: 'Haram',
        gross_units: 845_000,
        stone_units: 61_000,
        status: 'draft',
        parcel_id: own,
        tray_weighing_id: otherTray,
      }),
      '23503',
    );
  });
  it('S1 AC6: parcels, weighings and pieces get the shop’s Main shop location; a location sent in is ignored', async () => {
    const shop = await newShop(pool);
    const elsewhere = await newShop(pool, 'Other shop');
    const karigarId = await addKarigar(pool, shop);
    const parcel = await insertScoped<{ id: string; location_id: string }>(pool, shop, 'parcels', {
      code: 'BATCH-2026-046',
      karigar_id: karigarId,
      location_id: elsewhere.locationId,
    });
    expect(parcel.location_id).toBe(shop.locationId);
    for (let i = 0; i < 3; i++) await addWeighing(shop, parcel.id, i, 1_000_000, 0);
    const piece = await insertScoped<{ location_id: string }>(pool, shop, 'pieces', {
      tag_no: 'TAG-9111',
      name: 'Haram',
      gross_units: 845_000,
      stone_units: 61_000,
      status: 'draft',
      parcel_id: parcel.id,
      location_id: elsewhere.locationId,
    });
    expect(piece.location_id).toBe(shop.locationId);
    const name = await pool.query('select name from locations where id = $1', [shop.locationId]);
    expect(name.rows[0].name).toBe('Main shop');
    const trays = await pool.query('select distinct location_id from parcel_weighings where parcel_id = $1', [parcel.id]);
    expect(trays.rows).toEqual([{ location_id: shop.locationId }]);
  });
  it('S1 AC5: on prototype-shaped rows the migration leaves trays null, carries ticks over as all three true, and rolls back whole', async () => {
    const temp = await createTempDatabase();
    const before = mkdtempSync(join(tmpdir(), 'gs-ep21-'));
    const old = createPool(temp.url, 2);
    try {
      const files = listMigrationFiles(migrationsDir);
      const index = files.findIndex((f) => f.name === THIS_MIGRATION);
      expect(index).toBeGreaterThan(0);
      for (const f of files.slice(0, index)) cpSync(join(fileURLToPath(migrationsDir), f.file), join(before, f.file));
      await migrate(old, before);
      const shop = await newShop(old);
      const karigarId = await addKarigar(old, shop);
      const parcelId = (await insertScoped<{ id: string }>(old, shop, 'parcels', { code: 'BATCH-2026-043', karigar_id: karigarId })).id;
      const pieces = [await addPiece(old, shop, 'TAG-9109'), await addPiece(old, shop, 'TAG-9110')];
      for (const [position, pieceId] of pieces.entries()) {
        await old.query('update pieces set parcel_id = $2, status = $3 where id = $1', [pieceId, parcelId, 'draft']);
        await old.query('insert into parcel_qc_ticks (shop_id, parcel_id, piece_id, position) values ($1, $2, $3, $4)', [
          shop.shopId,
          parcelId,
          pieceId,
          position,
        ]);
      }
      const client = await old.connect();
      try {
        await client.query('begin');
        await client.query(files[index].sql);
        const trays = await client.query('select tray_weighing_id from pieces where parcel_id = $1', [parcelId]);
        expect(trays.rows).toEqual([{ tray_weighing_id: null }, { tray_weighing_id: null }]);
        const ticks = await client.query('select scale_agrees, hallmark, deductions from parcel_qc_ticks order by position');
        expect(ticks.rows).toEqual([
          { scale_agrees: true, hallmark: true, deductions: true },
          { scale_agrees: true, hallmark: true, deductions: true },
        ]);
        await client.query('rollback');
      } finally {
        client.release();
      }
      expect(Object.keys(await columnsOf(old, 'pieces'))).not.toContain('tray_weighing_id');
      expect(Object.keys(await columnsOf(old, 'parcel_qc_ticks'))).not.toContain('scale_agrees');
      expect((await old.query('select count(*)::int as n from parcel_qc_ticks')).rows[0].n).toBe(2);
    } finally {
      await old.end();
      await temp.drop();
      rmSync(before, { recursive: true, force: true });
    }
  }, 120_000);
});
