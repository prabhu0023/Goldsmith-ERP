/**
 * Gmail lead intake schema (design 2.14): mailbox_cursors, the inbound_messages thread index and
 * the lead_follow_up_added audit kind.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { columnsOf, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';
describeDb('Gmail lead intake schema', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(2);
  });
  afterAll(async () => {
    await pool.end();
  });
  const insertCursor = (shopId: string, mailbox: string, provider = 'gmail') =>
    pool.query(`insert into mailbox_cursors (shop_id, provider, mailbox, cursor, synced_at) values ($1, $2, $3, '1001', now())`, [
      shopId,
      provider,
      mailbox,
    ]);
  it('a cursor is kept for each shop, provider and mailbox; a repeat is refused, another mailbox or shop is not', async () => {
    const { shopId } = await newShop(pool, 'Gmail cursor');
    await insertCursor(shopId, 'shop@example.test');
    await expectPgError(insertCursor(shopId, 'shop@example.test'), '23505');
    await insertCursor(shopId, 'other@example.test');
    const other = await newShop(pool, 'Gmail cursor other');
    await insertCursor(other.shopId, 'shop@example.test');
  });
  it('a provider other than gmail and a cursor of a missing shop are refused', async () => {
    const { shopId } = await newShop(pool, 'Gmail cursor provider');
    await expectPgError(insertCursor(shopId, 'shop@example.test', 'outlook'), '23514');
    await expectPgError(insertCursor('00000000-0000-0000-0000-000000000000', 'shop@example.test'), '23503');
  });
  it('the table has the cursor and synced_at columns, both required', async () => {
    const cols = await columnsOf(pool, 'mailbox_cursors');
    expect(cols.cursor).toMatchObject({ type: 'text', nullable: false });
    expect(cols.synced_at).toMatchObject({ type: 'timestamp with time zone', nullable: false });
  });
  it('inbound_messages has an index on (shop_id, channel, thread_id) for the thread lookup', async () => {
    const { rows } = await pool.query<{ indexdef: string }>(`select indexdef from pg_indexes where indexname = 'inbound_messages_thread'`);
    expect(rows).toHaveLength(1);
    expect(rows[0].indexdef).toContain('(shop_id, channel, thread_id)');
  });
  it('the audit kind check accepts lead_follow_up_added and keeps the older kinds', async () => {
    const { shopId } = await newShop(pool, 'Gmail audit kind');
    for (const kind of ['lead_follow_up_added', 'lead_created', 'lead_sold_from_stock', 'lead_not_an_order']) {
      await pool.query(
        `insert into audit_entries (shop_id, actor_id, actor_name, actor_role, kind, entity_type, entity_id)
         values ($1, null, 'System (email intake)', 'system', $2, 'lead', 'LD-2027-001')`,
        [shopId, kind],
      );
    }
    await expectPgError(
      pool.query(
        `insert into audit_entries (shop_id, actor_id, actor_name, actor_role, kind, entity_type, entity_id)
         values ($1, null, 'System (email intake)', 'system', 'lead_not_a_kind', 'lead', 'LD-2027-001')`,
        [shopId],
      ),
      '23514',
    );
  });
});
