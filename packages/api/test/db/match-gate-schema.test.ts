/**
 * EP-23 schema: the verdict snapshot columns on parcels are nullable (a parcel never evaluated
 * holds none), an accepted loss always holds the loss and a reason of at least 3 characters, the
 * releasing user belongs to the parcel's shop, and the audit log accepts parcel_stopped and
 * piece_state_changed.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { newUser } from '../support/api-harness.js';
import { addKarigar, columnsOf, describeDb, expectPgError, newShop, type TestShop, testPool } from './db-test-helpers.js';

describeDb('EP-23 match gate schema', () => {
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

  it('the snapshot columns exist, are nullable and start empty', async () => {
    const columns = await columnsOf(pool, 'parcels');
    const snapshot = [
      'gap_gross_units',
      'gap_stone_units',
      'worst_gap_units',
      'ceiling_half_steps',
      'ceiling_line',
      'weighing_count',
      'expected_count',
      'tagged_count',
      'evaluated_at',
      'released_by',
    ];
    for (const name of snapshot) expect(columns[name]?.nullable, name).toBe(true);
    expect(columns.gap_gross_units.type).toBe('bigint');
    expect(columns.ceiling_half_steps.type).toBe('integer');
    const shop = await newShop(pool);
    const parcelId = await addParcel(shop);
    const { rows } = await pool.query(`select ${snapshot.join(', ')} from parcels where id = $1`, [parcelId]);
    expect(Object.values(rows[0]).every((v) => v === null)).toBe(true);
  });

  it('a negative ceiling is refused', async () => {
    const shop = await newShop(pool);
    const parcelId = await addParcel(shop);
    await expectPgError(pool.query('update parcels set ceiling_half_steps = -1 where id = $1', [parcelId]), '23514');
  });

  it('S11 rule: loss_accepted needs the loss and a reason of at least 3 characters; a reason is at most 300', async () => {
    const shop = await newShop(pool);
    const parcelId = await addParcel(shop);
    const accept = (lossUnits: number | null, reason: string | null) =>
      pool.query(`update parcels set resolution = 'loss_accepted', loss_units = $2, loss_reason = $3 where id = $1`, [parcelId, lossUnits, reason]);
    await expectPgError(accept(1380, 'ok'), '23514');
    await expectPgError(accept(1380, '  ok  '), '23514');
    await expectPgError(accept(1380, null), '23514');
    await expectPgError(accept(null, 'kemp stones lost in setting'), '23514');
    await expectPgError(accept(1380, 'x'.repeat(301)), '23514');
    await accept(1380, 'kemp stones lost in setting');
    const { rows } = await pool.query('select resolution, loss_units, loss_reason from parcels where id = $1', [parcelId]);
    expect(rows[0]).toEqual({ resolution: 'loss_accepted', loss_units: 1380, loss_reason: 'kemp stones lost in setting' });
  });

  it('released_by names a user of the same shop', async () => {
    const shop = await newShop(pool);
    const other = await newShop(pool);
    const parcelId = await addParcel(shop);
    const stranger = await newUser(pool, other, { name: 'Other shop staff' });
    await expectPgError(pool.query('update parcels set released_by = $2 where id = $1', [parcelId, stranger]), '23503');
    const rajesh = await newUser(pool, shop, { name: 'Rajesh Verma' });
    await pool.query('update parcels set released_by = $2 where id = $1', [parcelId, rajesh]);
  });

  it('the audit log accepts parcel_stopped and piece_state_changed and keeps the earlier kinds', async () => {
    const shop = await newShop(pool);
    const userId = await newUser(pool, shop, { name: 'Rajesh Verma' });
    for (const [kind, entityType] of [
      ['parcel_stopped', 'parcel'],
      ['piece_state_changed', 'piece'],
      ['tag_saved', 'piece'],
      ['parcel_created', 'parcel'],
    ]) {
      await pool.query(
        `insert into audit_entries (shop_id, actor_id, actor_name, actor_role, kind, entity_type, entity_id)
         values ($1, $2, 'Rajesh Verma', 'staff', $3, $4, 'BATCH-2026-044')`,
        [shop.shopId, userId, kind, entityType],
      );
    }
  });
});
