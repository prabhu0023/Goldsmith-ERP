/**
 * The estimates migration (20261225T1728): a sold estimate names its stock-out and no other does, the
 * status values, one line per piece and position, one approval per estimate, shop-matched foreign keys,
 * the version bump, and the estimate audit kinds and entity type.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, describeDb, expectPgError, newShop, testPool, type TestShop } from './db-test-helpers.js';

describeDb('estimates schema', () => {
  let pool: pg.Pool;
  let shop: TestShop;
  let other: TestShop;
  let owner: string;
  let customer: string;
  let seq = 0;
  beforeAll(async () => {
    pool = testPool();
    shop = await newShop(pool);
    other = await newShop(pool);
    owner = (
      await pool.query<{ id: string }>(
        `insert into users (shop_id, name, phone, email, role) values ($1, 'Sanjay Seth', '+91 90000 00088', 'est-owner@example.com', 'owner') returning id`,
        [shop.shopId],
      )
    ).rows[0].id;
    customer = (
      await pool.query<{ id: string }>(`insert into customers (shop_id, code, name, customer_group) values ($1, 'CU-E1', 'Ravi', 'Regular') returning id`, [shop.shopId])
    ).rows[0].id;
  });
  afterAll(async () => {
    await pool?.end();
  });
  const estimate = async (extra: { status?: string; stockOut?: string | null; soldAt?: string | null } = {}) =>
    (
      await pool.query<{ id: string }>(
        `insert into estimates (shop_id, code, customer_id, status, created_by, created_at, stock_out_id, sold_at)
         values ($1, $2, $3, $4, $5, now(), $6, $7) returning id`,
        [shop.shopId, `EST-9999-${String(++seq).padStart(3, '0')}`, customer, extra.status ?? 'pending', owner, extra.stockOut ?? null, extra.soldAt ?? null],
      )
    ).rows[0].id;
  const stockOut = async () =>
    (
      await pool.query<{ id: string }>(
        `insert into stock_outs (shop_id, code, seller_user_id, actor_user_id, billing_ref, invoice_no, at)
         values ($1, $2, $3, $3, 'REF', 'INV', now()) returning id`,
        [shop.shopId, `SO-E${++seq}`, owner],
      )
    ).rows[0].id;
  const line = (estimateId: string, pieceId: string, position: number, source = 'customer') =>
    pool.query(
      `insert into estimate_lines (shop_id, estimate_id, piece_id, position, tag_no, name, purity_label, gross_units, stone_units, net_units,
         touch_bp, add_on_bp, add_on_source, charged_bp, fine_units, stone_amount_paise, hallmark_paise)
       values ($1, $2, $3, $4, 'TAG', 'Piece', '22K', 708200, 0, 708200, 9160, 740, $5, 9900, 701118, 0, 0)`,
      [shop.shopId, estimateId, pieceId, position, source],
    );

  it('a sold estimate names its stock-out and sale time, and a pending or approved one names neither', async () => {
    const so = await stockOut();
    await estimate({ status: 'sold', stockOut: so, soldAt: new Date().toISOString() });
    await expectPgError(estimate({ status: 'sold' }), '23514');
    await expectPgError(estimate({ status: 'pending', stockOut: await stockOut(), soldAt: new Date().toISOString() }), '23514');
    await estimate({ status: 'approved' });
    await expectPgError(estimate({ status: 'shipped' }), '23514');
  });

  it('one stock-out belongs to one estimate only', async () => {
    const so = await stockOut();
    await estimate({ status: 'sold', stockOut: so, soldAt: new Date().toISOString() });
    await expectPgError(estimate({ status: 'sold', stockOut: so, soldAt: new Date().toISOString() }), '23505');
  });

  it('codes are unique per shop and the version is raised by the database', async () => {
    const id = await estimate();
    const before = (await pool.query<{ version: number }>('select version from estimates where id = $1', [id])).rows[0].version;
    await pool.query(`update estimates set status = 'approved' where id = $1`, [id]);
    expect((await pool.query<{ version: number }>('select version from estimates where id = $1', [id])).rows[0].version).toBe(before + 1);
    const code = (await pool.query<{ code: string }>('select code from estimates where id = $1', [id])).rows[0].code;
    await expectPgError(
      pool.query(`insert into estimates (shop_id, code, customer_id, created_by, created_at) values ($1, $2, $3, $4, now())`, [shop.shopId, code, customer, owner]),
      '23505',
    );
  });

  it('a piece is on a line once and a position is used once; the add-on source is customer or none', async () => {
    const id = await estimate();
    const piece = await addPiece(pool, shop, `TAG-ES${++seq}`);
    const second = await addPiece(pool, shop, `TAG-ES${++seq}`);
    await line(id, piece, 0);
    await expectPgError(line(id, piece, 1), '23505');
    await expectPgError(line(id, second, 0), '23505');
    await expectPgError(line(id, second, 1, 'guess'), '23514');
    await line(id, second, 1, 'none');
    const other = await estimate();
    await line(other, piece, 0);
  });

  it('an estimate has one approval, and every foreign key stays inside the shop', async () => {
    const id = await estimate();
    await pool.query(`insert into estimate_approvals (shop_id, code, estimate_id, approved_by, approved_at) values ($1, 'EA-9999-001', $2, $3, now())`, [shop.shopId, id, owner]);
    await expectPgError(
      pool.query(`insert into estimate_approvals (shop_id, code, estimate_id, approved_by, approved_at) values ($1, 'EA-9999-002', $2, $3, now())`, [shop.shopId, id, owner]),
      '23505',
    );
    await expectPgError(
      pool.query(`insert into estimates (shop_id, code, customer_id, created_by, created_at) values ($1, 'EST-9999-900', $2, $3, now())`, [other.shopId, customer, owner]),
      '23503',
    );
    const foreignPiece = await addPiece(pool, other, `TAG-ES${++seq}`);
    await expectPgError(line(id, foreignPiece, 5), '23503');
  });

  it('the audit table accepts the estimate kinds and the estimate entity type', async () => {
    for (const kind of ['estimate_created', 'estimate_approved', 'estimate_sold']) {
      await pool.query(
        `insert into audit_entries (shop_id, actor_id, actor_name, actor_role, kind, summary, entity_type, entity_id)
         values ($1, $2, 'Sanjay Seth', 'owner', $3, 'x', 'estimate', 'EST-9999-001')`,
        [shop.shopId, owner, kind],
      );
    }
  });
});
