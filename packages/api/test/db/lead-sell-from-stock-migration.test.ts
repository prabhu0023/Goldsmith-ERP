import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { addPiece, columnsOf, createTempDatabase, describeDb, expectPgError, newShop, type TestShop } from './db-test-helpers.js';
const REAL = fileURLToPath(new URL('../../migrations/', import.meta.url));
const SELL = '20261212T1326_lead_sell_from_stock.sql';
describeDb('sell a lead from stock migration (lead_item_pieces, stock_outs.lead_id)', () => {
  let db: { url: string; drop(): Promise<void> };
  let pool: pg.Pool;
  let before: string;
  beforeEach(async () => {
    db = await createTempDatabase();
    pool = createPool(db.url, 2);
    // Every real migration except this one: the database as it was when a line linked one piece in a column.
    before = mkdtempSync(join(tmpdir(), 'gs-before-sell-from-stock-'));
    for (const file of readdirSync(REAL)) if (file !== SELL) copyFileSync(join(REAL, file), join(before, file));
    await migrate(pool, before);
  });
  afterEach(async () => {
    await pool.end();
    await db.drop();
    rmSync(before, { recursive: true, force: true });
  });
  const addLead = async (shop: TestShop, code: string): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        `insert into leads (shop_id, code, title, source, state) values ($1, $2, 'Bridal set', 'counter', 'being_worked') returning id`,
        [shop.shopId, code],
      )
    ).rows[0].id;
  const addLine = async (shop: TestShop, leadId: string, position: number, pieceId: string | null): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        `insert into lead_items (shop_id, lead_id, position, name, qty, route_kind, route_piece_id, routed_at)
         values ($1, $2, $3, 'Haram', 2, $4, $5, $6) returning id`,
        [shop.shopId, leadId, position, pieceId ? 'stock' : null, pieceId, pieceId ? '2026-11-21T10:00:00Z' : null],
      )
    ).rows[0].id;
  it('copies each existing stock link into lead_item_pieces as the first piece and leaves unlinked lines alone', async () => {
    const shop = await newShop(pool);
    const lead = await addLead(shop, 'LD-2026-801');
    const piece = await addPiece(pool, shop, 'TAG-8011');
    const linked = await addLine(shop, lead, 0, piece);
    await addLine(shop, lead, 1, null);
    await migrate(pool, REAL);
    const rows = await pool.query(
      `select lead_item_id, piece_id, position, to_char(linked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as linked_utc
         from lead_item_pieces where shop_id = $1`,
      [shop.shopId],
    );
    expect(rows.rows).toEqual([{ lead_item_id: linked, piece_id: piece, position: 0, linked_utc: '2026-11-21T10:00' }]);
  });
  it('keeps one row per line and piece and per line position, and refuses a line or piece of another shop', async () => {
    const shop = await newShop(pool);
    const other = await newShop(pool, 'Other shop');
    const lead = await addLead(shop, 'LD-2026-802');
    const line = await addLine(shop, lead, 0, null);
    const first = await addPiece(pool, shop, 'TAG-8021');
    const second = await addPiece(pool, shop, 'TAG-8022');
    const foreign = await addPiece(pool, other, 'TAG-8023');
    await migrate(pool, REAL);
    const link = (shopId: string, pieceId: string, position: number) =>
      pool.query(`insert into lead_item_pieces (shop_id, lead_item_id, piece_id, position) values ($1, $2, $3, $4)`, [shopId, line, pieceId, position]);
    await link(shop.shopId, first, 0);
    await link(shop.shopId, second, 1);
    await expectPgError(link(shop.shopId, first, 2), '23505');
    await expectPgError(link(shop.shopId, await addPiece(pool, shop, 'TAG-8024'), 1), '23505');
    await expectPgError(link(shop.shopId, foreign, 2), '23503');
    await expectPgError(link(other.shopId, foreign, 3), '23503');
  });
  it('adds stock_outs.lead_id, a nullable reference to a lead of the same shop', async () => {
    const shop = await newShop(pool);
    const other = await newShop(pool, 'Other shop');
    const lead = await addLead(shop, 'LD-2026-803');
    const seller = (
      await pool.query<{ id: string }>(
        `insert into users (shop_id, name, phone, email, role, status) values ($1, 'Rajesh Verma', '+918800000001', 'r@example.test', 'staff', 'active') returning id`,
        [shop.shopId],
      )
    ).rows[0].id;
    await migrate(pool, REAL);
    expect((await columnsOf(pool, 'stock_outs')).lead_id).toMatchObject({ type: 'uuid', nullable: true });
    const sale = (leadId: string | null, shopId = shop.shopId) =>
      pool.query(
        `insert into stock_outs (shop_id, code, seller_user_id, actor_user_id, billing_ref, invoice_no, at, lead_id)
         values ($1, $2, $3, $3, 'REF-1', 'INV-1', now(), $4)`,
        [shopId, `SO-${Math.random().toString(36).slice(2, 8)}`, seller, leadId],
      );
    await sale(null);
    await sale(lead);
    await expectPgError(sale('00000000-0000-4000-8000-000000000000'), '23503');
    await expectPgError(sale(lead, other.shopId), '23503');
  });
  it('accepts the lead_sold_from_stock audit kind and still refuses an unknown one', async () => {
    const shop = await newShop(pool);
    const owner = (
      await pool.query<{ id: string }>(
        `insert into users (shop_id, name, phone, email, role) values ($1, 'Sanjay Seth', '+91 90000 00009', 'owner@example.com', 'owner') returning id`,
        [shop.shopId],
      )
    ).rows[0].id;
    await migrate(pool, REAL);
    const entry = (kind: string) =>
      pool.query(
        `insert into audit_entries (shop_id, code, actor_id, actor_name, actor_role, kind, summary, entity_type, entity_id)
         values ($1, $2, $4, 'Sanjay Seth', 'owner', $3, 'Lead sold from stock', 'lead', 'LD-2026-804')`,
        [shop.shopId, `AU-${kind.length}`, kind, owner],
      );
    await entry('lead_sold_from_stock');
    await expectPgError(entry('lead_sold_for_free'), '23514');
  });
});
