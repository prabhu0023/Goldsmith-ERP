/** Scrap requests table (EP-27-S1 AC1 to AC5): decider and pool-entry columns, one pending request per piece, checks. */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, columnsOf, describeDb, expectPgError, newShop, type TestShop, testPool } from './db-test-helpers.js';

describeDb('scrap_requests (EP-27-S1)', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  let seq = 0;
  const addUser = async (shop: TestShop, name: string): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        `insert into users (shop_id, name, phone, email, role, status)
         values ($1, $2, $3, $4, 'staff', 'active') returning id`,
        [shop.shopId, name, `+9198${String(++seq).padStart(8, '0')}`, `${randomUUID()}@example.test`],
      )
    ).rows[0].id;
  const addRequest = (
    shopId: string,
    pieceId: string,
    v: {
      status?: string;
      reason?: string | null;
      requestedById?: string | null;
      decidedById?: string | null;
      decidedAt?: Date | null;
    } = {},
  ) =>
    pool.query(
      `insert into scrap_requests (shop_id, code, piece_id, reason, requested_by_id, requested_by_name, requested_at, status, decided_by_id, decided_at)
       values ($1, $2, $3, $4, $5, 'Rajesh Verma', now(), $6, $7, $8)`,
      [
        shopId,
        `SR-${randomUUID().slice(0, 8)}`,
        pieceId,
        v.reason === undefined ? 'Broken' : v.reason,
        v.requestedById ?? null,
        v.status ?? 'pending',
        v.decidedById ?? null,
        v.decidedAt ?? null,
      ],
    );

  it('AC1: the table holds the requester and decider ids, the decider name and the pool entry code, all nullable', async () => {
    const columns = await columnsOf(pool, 'scrap_requests');
    expect(columns.requested_by_id).toMatchObject({ type: 'uuid', nullable: true });
    expect(columns.decided_by_id).toMatchObject({ type: 'uuid', nullable: true });
    expect(columns.decided_by_name).toMatchObject({ type: 'text', nullable: true });
    expect(columns.pool_entry_code).toMatchObject({ type: 'text', nullable: true });
    const shop = await newShop(pool);
    const pieceId = await addPiece(pool, shop, 'TAG-7701');
    const rajesh = await addUser(shop, 'Rajesh Verma');
    await addRequest(shop.shopId, pieceId, { requestedById: rajesh });
    const { rows } = await pool.query('select status, requested_by_id, decided_at, decided_by_id from scrap_requests where shop_id = $1', [shop.shopId]);
    expect(rows).toEqual([{ status: 'pending', requested_by_id: rajesh, decided_at: null, decided_by_id: null }]);
  });
  it('AC1: the requester and the decider must be users of the same shop', async () => {
    const shop = await newShop(pool);
    const other = await newShop(pool);
    const pieceId = await addPiece(pool, shop, 'TAG-7701');
    const stranger = await addUser(other, 'Deepak Rao');
    await expectPgError(addRequest(shop.shopId, pieceId, { requestedById: stranger }), '23503');
    await expectPgError(addRequest(shop.shopId, pieceId, { status: 'declined', decidedById: stranger, decidedAt: new Date() }), '23503');
    await expectPgError(addRequest(shop.shopId, pieceId, { requestedById: randomUUID() }), '23503');
  });
  it('AC2: a second pending request for one piece fails with 23505', async () => {
    const shop = await newShop(pool);
    const pieceId = await addPiece(pool, shop, 'TAG-7701');
    await addRequest(shop.shopId, pieceId);
    await expectPgError(addRequest(shop.shopId, pieceId), '23505');
    const other = await addPiece(pool, shop, 'TAG-7702');
    await addRequest(shop.shopId, other);
  });
  it('AC3: a new pending request after a declined one is accepted', async () => {
    const shop = await newShop(pool);
    const pieceId = await addPiece(pool, shop, 'TAG-7701');
    const sanjay = await addUser(shop, 'Sanjay Seth');
    await addRequest(shop.shopId, pieceId, { status: 'declined', decidedById: sanjay, decidedAt: new Date() });
    await addRequest(shop.shopId, pieceId);
    await addRequest(shop.shopId, pieceId, { status: 'scrapped', decidedById: sanjay, decidedAt: new Date() });
    const { rows } = await pool.query('select status from scrap_requests where shop_id = $1 order by status', [shop.shopId]);
    expect(rows.map((r) => r.status)).toEqual(['declined', 'pending', 'scrapped']);
  });
  it('AC4: the status "approved", an empty reason and an unknown piece are refused', async () => {
    const shop = await newShop(pool);
    const pieceId = await addPiece(pool, shop, 'TAG-7701');
    await expectPgError(addRequest(shop.shopId, pieceId, { status: 'approved' }), '23514');
    for (const reason of ['', '   ', null]) await expectPgError(addRequest(shop.shopId, pieceId, { reason }), '23514');
    await expectPgError(addRequest(shop.shopId, randomUUID()), '23503');
    await addRequest(shop.shopId, pieceId);
  });
  it('AC5: a decided request needs a decider and a time; a pending one has neither', async () => {
    const shop = await newShop(pool);
    const pieceId = await addPiece(pool, shop, 'TAG-7701');
    const sanjay = await addUser(shop, 'Sanjay Seth');
    for (const status of ['scrapped', 'declined']) {
      await expectPgError(addRequest(shop.shopId, pieceId, { status }), '23514');
      await expectPgError(addRequest(shop.shopId, pieceId, { status, decidedAt: new Date() }), '23514');
      await expectPgError(addRequest(shop.shopId, pieceId, { status, decidedById: sanjay }), '23514');
    }
    await expectPgError(addRequest(shop.shopId, pieceId, { decidedById: sanjay, decidedAt: new Date() }), '23514');
    await expectPgError(addRequest(shop.shopId, pieceId, { decidedAt: new Date() }), '23514');
    await expectPgError(addRequest(shop.shopId, pieceId, { decidedById: sanjay }), '23514');
    await addRequest(shop.shopId, pieceId, { status: 'scrapped', decidedById: sanjay, decidedAt: new Date() });
  });
});
