/**
 * Helpers for tests that need PostgreSQL. They run only when TEST_DATABASE_URL is set
 * (see global-setup.ts); otherwise describeDb skips the whole block.
 */
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { describe, expect } from 'vitest';
import { appRoleUrl, credentialsOf } from '../../src/db/app-role.js';
import { createPool } from '../../src/db/connection.js';
import { testDatabaseUrl } from '../../src/lane.js';

/** TEST_DATABASE_URL, or the lane's test database when LANE is set (src/lane.ts). */
const testUrl = testDatabaseUrl() ?? '';

export const dbEnabled = testUrl !== '';

/** `describe` when the test database is configured, `describe.skip` otherwise. */
export const describeDb = dbEnabled ? describe : describe.skip;

type Queryable = pg.Pool | pg.PoolClient;

/** A pool on the shared test database (already migrated by global-setup). End it in afterAll. */
export function testPool(max = 5): pg.Pool {
  if (!dbEnabled) throw new Error('TEST_DATABASE_URL is not set');
  return createPool(testUrl, max);
}

/**
 * A pool on the test database as the api's role goldsmith_app (FU-001): it can change every table
 * but only read and add audit entries. global-setup.ts gives the role LOGIN. End it in afterAll.
 */
export function appRolePool(max = 5): pg.Pool {
  if (!dbEnabled) throw new Error('TEST_DATABASE_URL is not set');
  return createPool(appRoleUrl(testUrl, credentialsOf(process.env.APP_DATABASE_URL)), max);
}
/** A fresh, empty database next to the test database, for tests that need a clean slate. */
export async function createTempDatabase(): Promise<{ url: string; drop(): Promise<void> }> {
  const name = `gs_tmp_${randomBytes(6).toString('hex')}`;
  const admin = testPool(1);
  try {
    await admin.query(`create database "${name}"`);
  } finally {
    await admin.end();
  }
  const url = new URL(testUrl);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    async drop() {
      const pool = testPool(1);
      try {
        await pool.query(`drop database if exists "${name}" with (force)`);
      } finally {
        await pool.end();
      }
    },
  };
}

/**
 * Insert a shop (its "Main shop" location and settings row are created by triggers) and return
 * both ids. A test shop has the metal pool switched on, so the pool tests exercise the ledger;
 * pass `metalPool: false` for the shipped default (off, migration 20261209T1158).
 */
export async function newShop(
  client: Queryable,
  name = 'Test shop',
  options: { metalPool?: boolean } = {},
): Promise<{ shopId: string; locationId: string }> {
  const shop = await client.query<{ id: string }>('insert into shops (name) values ($1) returning id', [name]);
  const shopId = shop.rows[0].id;
  // Schema tests run on a database migrated part of the way; the column exists from 20261209T1158.
  const column = await client.query(
    `select 1 from information_schema.columns where table_schema = 'public' and table_name = 'settings' and column_name = 'metal_pool_enabled'`,
  );
  if (column.rows.length > 0) {
    await client.query('update settings set metal_pool_enabled = $2 where shop_id = $1', [shopId, options.metalPool ?? true]);
  }
  const loc = await client.query<{ id: string }>('select id from locations where shop_id = $1', [shopId]);
  return { shopId, locationId: loc.rows[0].id };
}

export interface ColumnInfo {
  type: string;
  nullable: boolean;
  default: string | null;
}

/** Columns of a table in schema public, keyed by name (from information_schema). */
export async function columnsOf(client: Queryable, table: string): Promise<Record<string, ColumnInfo>> {
  const res = await client.query<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
    `select column_name, data_type, is_nullable, column_default from information_schema.columns
      where table_schema = 'public' and table_name = $1`,
    [table],
  );
  const cols: Record<string, ColumnInfo> = {};
  for (const r of res.rows) {
    cols[r.column_name] = { type: r.data_type, nullable: r.is_nullable === 'YES', default: r.column_default };
  }
  return cols;
}

export interface TestShop {
  shopId: string;
  locationId: string;
}

/** Insert a piece in stock (48.65 g gross, 7.06 g stone unless overridden); returns its id. */
export async function addPiece(
  client: Queryable,
  shop: TestShop,
  tagNo: string,
  values: { huid?: string | null; grossUnits?: number; stoneUnits?: number } = {},
): Promise<string> {
  const res = await client.query<{ id: string }>(
    `insert into pieces (shop_id, location_id, tag_no, name, huid, gross_units, stone_units, status)
     values ($1, $2, $3, 'Test piece', $4, $5, $6, 'in_stock') returning id`,
    [shop.shopId, shop.locationId, tagNo, values.huid ?? null, values.grossUnits ?? 486500, values.stoneUnits ?? 70600],
  );
  return res.rows[0].id;
}

/** Insert a karigar; returns its id. */
export async function addKarigar(client: Queryable, shop: TestShop, code = 'KG-01'): Promise<string> {
  const res = await client.query<{ id: string }>(
    `insert into karigars (shop_id, code, name, email, wastage_bp)
     values ($1, $2, 'Test karigar', lower($2) || '@example.test', 70) returning id`,
    [shop.shopId, code],
  );
  return res.rows[0].id;
}

/** Insert a stored file (EP-09; a JPEG uploaded by the system unless overridden); returns its id. */
export async function addStoredFile(
  client: Queryable,
  shop: TestShop,
  code = 'FILE-2026-00001',
  values: { contentType?: string; retentionClass?: string } = {},
): Promise<string> {
  const res = await client.query<{ id: string }>(
    `insert into stored_files (shop_id, code, storage_key, original_name, content_type, size_bytes,
       uploaded_by_name, uploaded_at, retention_class)
     values ($1, $2, $3, 'photo.jpg', $4, 1024, 'Test', now(), $5) returning id`,
    [shop.shopId, code, `files/${randomBytes(16).toString('hex')}`, values.contentType ?? 'image/jpeg', values.retentionClass ?? 'standard'],
  );
  return res.rows[0].id;
}
/**
 * Expect the promise to fail with the given PostgreSQL error code: 23514 check, 23503 foreign
 * key, 23505 unique, 23502 not null, P0001 raised exception.
 */
export async function expectPgError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code });
}
