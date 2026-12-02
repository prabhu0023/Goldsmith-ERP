/**
 * EP-24-S1 schema: a problem names exactly one target through the column of its kind, an open
 * problem has no clearance fields and a cleared one has who and when, raised_by and cleared_by are
 * users of the same shop, and open problems are indexed per target and for the oldest-first list.
 * S1 AC4 (the seeded PR-101 and the next code PR-102) is in seed.test.ts, which owns the seeded
 * database.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { newUser } from '../support/api-harness.js';
import { addKarigar, addPiece, describeDb, expectPgError, newShop, type TestShop, testPool } from './db-test-helpers.js';
describeDb('EP-24-S1 stop-the-line schema', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool.end();
  });
  let seq = 0;
  const addParcel = async (shop: TestShop) => {
    seq += 1;
    const karigarId = await addKarigar(pool, shop, `KG-P${seq}`);
    return (await insertScoped<{ id: string }>(pool, shop, 'parcels', { code: `BATCH-2026-${seq}`, karigar_id: karigarId })).id;
  };
  const addProblem = (shop: TestShop, fields: Record<string, unknown>) => {
    seq += 1;
    return insertScoped(pool, shop, 'problems', {
      code: `PR-${seq}`,
      text: 'Clasp loose',
      raised_by_name: 'Rajesh Verma',
      raised_by_role: 'staff',
      raised_at: new Date('2026-11-21T10:00:00Z'),
      ...fields,
    });
  };
  it('S1 AC2: a piece problem that also names a parcel is refused', async () => {
    const shop = await newShop(pool);
    const pieceId = await addPiece(pool, shop, 'TAG-8802');
    const parcelId = await addParcel(shop);
    await expectPgError(addProblem(shop, { target_kind: 'piece', piece_id: pieceId, parcel_id: parcelId }), '23514');
    await addProblem(shop, { target_kind: 'piece', piece_id: pieceId });
  });
  it('S1 AC5: a cleared problem needs who and when; an open one holds no clearance field', async () => {
    const shop = await newShop(pool);
    const parcelId = await addParcel(shop);
    const at = new Date('2026-11-21T11:00:00Z');
    const target = { target_kind: 'parcel', parcel_id: parcelId };
    await expectPgError(addProblem(shop, { ...target, status: 'cleared', cleared_at: at }), '23514');
    await expectPgError(addProblem(shop, { ...target, status: 'cleared', cleared_by_name: 'Sanjay Seth' }), '23514');
    await expectPgError(addProblem(shop, { ...target, status: 'open', cleared_at: at }), '23514');
    await expectPgError(addProblem(shop, { ...target, status: 'open', cleared_by_name: 'Sanjay Seth' }), '23514');
    const sanjay = await newUser(pool, shop, { name: 'Sanjay Seth', role: 'owner' });
    await expectPgError(addProblem(shop, { ...target, status: 'open', cleared_by: sanjay }), '23514');
    await addProblem(shop, { ...target, status: 'cleared', cleared_at: at, cleared_by_name: 'Sanjay Seth', cleared_by: sanjay });
    // A seeded clearance carries the name only.
    await addProblem(shop, { ...target, status: 'cleared', cleared_at: at, cleared_by_name: 'Sanjay Seth' });
  });
  it('S1 rule: raised_by and cleared_by name users of the same shop', async () => {
    const shop = await newShop(pool);
    const other = await newShop(pool);
    const parcelId = await addParcel(shop);
    const stranger = await newUser(pool, other, { name: 'Other shop staff' });
    const target = { target_kind: 'parcel', parcel_id: parcelId };
    await expectPgError(addProblem(shop, { ...target, raised_by: stranger }), '23503');
    const at = new Date('2026-11-21T11:00:00Z');
    await expectPgError(
      addProblem(shop, { ...target, status: 'cleared', cleared_at: at, cleared_by_name: 'Other', cleared_by: stranger }),
      '23503',
    );
    const rajesh = await newUser(pool, shop, { name: 'Rajesh Verma' });
    await addProblem(shop, { ...target, raised_by: rajesh });
  });
  it('S1 rule: open problems are indexed per parcel, job and piece, and by raised time for the list', async () => {
    const { rows } = await pool.query<{ indexname: string; indexdef: string }>(
      `select indexname, indexdef from pg_indexes where tablename = 'problems' and indexname like 'problems_open_%' order by indexname`,
    );
    expect(rows.map((r) => r.indexname)).toEqual(['problems_open_job', 'problems_open_parcel', 'problems_open_piece', 'problems_open_raised']);
    const columns = Object.fromEntries(rows.map((r) => [r.indexname, /\((.*)\) WHERE/.exec(r.indexdef)?.[1]]));
    expect(columns).toEqual({
      problems_open_job: 'shop_id, job_id',
      problems_open_parcel: 'shop_id, parcel_id',
      problems_open_piece: 'shop_id, piece_id',
      problems_open_raised: 'shop_id, raised_at, id',
    });
    for (const r of rows) expect(r.indexdef, r.indexname).toContain(`WHERE (status = 'open'::text)`);
  });
});
