import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  addPiece,
  columnsOf,
  describeDb,
  expectPgError,
  newShop,
  type TestShop,
  testPool,
} from './db-test-helpers.js';
describeDb('stock-out record and seller sale count (EP-26-S1, S9)', () => {
  let pool: pg.Pool;
  let phones = 0;
  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  const addUser = async (shop: TestShop, name = 'Rajesh Verma'): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        `insert into users (shop_id, name, phone, email, role, status)
         values ($1, $2, $3, $4, 'staff', 'active') returning id`,
        [shop.shopId, name, `+9188${String(++phones).padStart(8, '0')}`, `${randomUUID()}@example.test`],
      )
    ).rows[0].id;
  const addStockOut = async (
    shop: TestShop,
    sellerId: string | null,
    values: { code?: string; reference?: string | null; invoice?: string } = {},
  ): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        `insert into stock_outs (shop_id, code, seller_user_id, actor_user_id, billing_ref, invoice_no, at)
         values ($1, $2, $3, $3, $4, $5, now()) returning id`,
        [
          shop.shopId,
          values.code ?? `SO-${randomUUID().slice(0, 8)}`,
          sellerId,
          values.reference === undefined ? 'REF-1' : values.reference,
          values.invoice ?? 'INV-2026-0855',
        ],
      )
    ).rows[0].id;
  const addChild = (shop: TestShop, stockOutId: string, pieceId: string, position: number) =>
    pool.query('insert into stock_out_pieces (shop_id, stock_out_id, piece_id, position) values ($1, $2, $3, $4)', [
      shop.shopId,
      stockOutId,
      pieceId,
      position,
    ]);
  it('AC1: stores one stock-out row with one child row per piece and a time', async () => {
    const shop = await newShop(pool);
    const seller = await addUser(shop);
    const a = await addPiece(pool, shop, 'TAG-8841');
    const b = await addPiece(pool, shop, 'TAG-9040');
    const id = await addStockOut(shop, seller);
    await addChild(shop, id, a, 0);
    await addChild(shop, id, b, 1);
    const header = await pool.query('select at from stock_outs where id = $1', [id]);
    expect(header.rows).toHaveLength(1);
    expect(header.rows[0].at).toBeInstanceOf(Date);
    const children = await pool.query(
      'select p.tag_no from stock_out_pieces sp join pieces p on p.id = sp.piece_id where sp.stock_out_id = $1 order by sp.position',
      [id],
    );
    expect(children.rows.map((r) => r.tag_no)).toEqual(['TAG-8841', 'TAG-9040']);
  });
  it('AC2: leaves the amount and the customer empty and sets the shop', async () => {
    const shop = await newShop(pool);
    const id = await addStockOut(shop, await addUser(shop));
    const { rows } = await pool.query('select shop_id, amount_inr, customer_id from stock_outs where id = $1', [id]);
    expect(rows[0]).toEqual({ shop_id: shop.shopId, amount_inr: null, customer_id: null });
    const cols = await columnsOf(pool, 'stock_outs');
    expect(cols.amount_inr).toMatchObject({ nullable: true, default: null });
    expect(cols.customer_id).toMatchObject({ nullable: true, default: null });
  });
  it('AC3: refuses a second stock-out row for a piece that already left', async () => {
    const shop = await newShop(pool);
    const seller = await addUser(shop);
    const piece = await addPiece(pool, shop, 'TAG-8841');
    const first = await addStockOut(shop, seller);
    await addChild(shop, first, piece, 0);
    const second = await addStockOut(shop, seller);
    await expectPgError(addChild(shop, second, piece, 0), '23505');
  });
  it('AC4: refuses a missing seller, a blank reference and a blank invoice number', async () => {
    const shop = await newShop(pool);
    const seller = await addUser(shop);
    await expectPgError(addStockOut(shop, null), '23502');
    await expectPgError(addStockOut(shop, seller, { reference: null }), '23502');
    await expectPgError(addStockOut(shop, seller, { reference: '   ' }), '23514');
    await expectPgError(addStockOut(shop, seller, { reference: '' }), '23514');
    await expectPgError(addStockOut(shop, seller, { invoice: ' ' }), '23514');
    await expectPgError(addStockOut(shop, seller, { invoice: '' }), '23514');
  });
  it('refuses a seller who is not a user of the shop, and a customer who is not one either', async () => {
    const shop = await newShop(pool);
    const other = await newShop(pool, 'Other shop');
    await expectPgError(addStockOut(shop, randomUUID()), '23503');
    await expectPgError(addStockOut(shop, await addUser(other)), '23503');
    await expectPgError(
      pool.query(
        `insert into stock_outs (shop_id, code, seller_user_id, actor_user_id, billing_ref, invoice_no, at, customer_id)
         values ($1, 'SO-X', $2, $2, 'REF-1', 'INV-1', now(), $3)`,
        [shop.shopId, await addUser(shop), randomUUID()],
      ),
      '23503',
    );
  });
  it('keeps no unique key on the reference or the invoice number (open owner question)', async () => {
    const shop = await newShop(pool);
    const seller = await addUser(shop);
    await addStockOut(shop, seller, { reference: 'REF-1', invoice: 'INV-1' });
    await addStockOut(shop, seller, { reference: 'REF-1', invoice: 'INV-1' });
  });
  it('rejects a negative sale count and a second count row for one seller', async () => {
    const shop = await newShop(pool);
    const seller = await addUser(shop);
    const add = (count: number) =>
      pool.query('insert into seller_sales_counts (shop_id, user_id, sales_count) values ($1, $2, $3)', [
        shop.shopId,
        seller,
        count,
      ]);
    await expectPgError(add(-1), '23514');
    await add(18);
    await expectPgError(add(1), '23505');
  });
});
