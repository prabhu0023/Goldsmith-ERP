import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { columnsOf, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';

describeDb('scale registry storage (EP-14-S1, S9)', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool.end();
  });

  let n = 0;
  const addScale = (shopId: string, locationId: string, values: Record<string, unknown> = {}) => {
    n += 1;
    const row = { readability_units: 1, capacity_units: 6000000, ...values };
    const keys = Object.keys(row);
    return pool.query<{ id: string; version: number; status: string }>(
      `insert into scales (shop_id, location_id, code, name, ${keys.join(', ')})
       values ($1, $2, $3, 'Bench balance', ${keys.map((_, i) => `$${i + 4}`).join(', ')})
       returning id, version, status`,
      [shopId, locationId, `SC-${n}`, ...Object.values(row)],
    );
  };

  describe('scales (S1)', () => {
    it('AC1: integer readability and capacity, status, counter, timestamps and version 1', async () => {
      const cols = await columnsOf(pool, 'scales');
      expect(cols.readability_units.type).toBe('bigint');
      expect(cols.capacity_units.type).toBe('bigint');
      expect(cols.status).toMatchObject({ type: 'text', nullable: false });
      expect(cols.counter_key).toMatchObject({ type: 'text', nullable: true });
      expect(cols.created_at).toMatchObject({ type: 'timestamp with time zone', nullable: false });
      expect(cols.retired_at).toMatchObject({ type: 'timestamp with time zone', nullable: true });
      expect(cols.version).toMatchObject({ type: 'integer', nullable: false });
      const { shopId, locationId } = await newShop(pool);
      const { rows } = await addScale(shopId, locationId);
      expect(rows[0]).toMatchObject({ version: 1, status: 'active' });
    });

    it('AC1: the version rises on every update', async () => {
      const { shopId, locationId } = await newShop(pool);
      const { rows } = await addScale(shopId, locationId);
      const updated = await pool.query('update scales set name = $2 where id = $1 returning version', [rows[0].id, 'Bench']);
      expect(updated.rows[0].version).toBe(2);
    });

    it('AC1: refuses a status other than active or retired', async () => {
      const { shopId, locationId } = await newShop(pool);
      await expectPgError(addScale(shopId, locationId, { status: 'broken' }), '23514');
      await addScale(shopId, locationId, { status: 'retired', retired_at: new Date() });
    });

    it('AC3: refuses a readability or capacity of zero or below', async () => {
      const { shopId, locationId } = await newShop(pool);
      await expectPgError(addScale(shopId, locationId, { readability_units: 0 }), '23514');
      await expectPgError(addScale(shopId, locationId, { readability_units: -1 }), '23514');
      await expectPgError(addScale(shopId, locationId, { capacity_units: 0 }), '23514');
    });

    it("AC6: the location is the shop's own, whatever the caller passes", async () => {
      const shop = await newShop(pool);
      const row = await insertScoped<{ location_id: string }>(pool, shop, 'scales', {
        code: 'SC-LOC',
        name: 'Bench balance',
        readability_units: 1,
        capacity_units: 6000000,
        location_id: randomUUID(),
      });
      expect(row.location_id).toBe(shop.locationId);
    });
  });

  describe('user_scale_preference (S9)', () => {
    const addUserAndSession = async (shopId: string) => {
      const user = await pool.query<{ id: string }>(
        `insert into users (shop_id, name, phone, email, role) values ($1, 'Rajesh Verma', $2, $3, 'staff') returning id`,
        [shopId, `+9198${String(Date.now() % 1e8).padStart(8, '0')}${n++}`, `u${n}-${randomUUID()}@example.test`],
      );
      const session = await pool.query<{ id: string }>(
        `insert into sessions (shop_id, user_id, expires_at, token_hash, role_at_issue)
         values ($1, $2, now() + interval '1 hour', $3, 'staff') returning id`,
        [shopId, user.rows[0].id, randomUUID()],
      );
      return { userId: user.rows[0].id, sessionId: session.rows[0].id };
    };

    it('holds one row per user, with the scale and the session', async () => {
      const { shopId, locationId } = await newShop(pool);
      const scale = (await addScale(shopId, locationId)).rows[0].id;
      const { userId, sessionId } = await addUserAndSession(shopId);
      const insert = () =>
        pool.query('insert into user_scale_preference (shop_id, user_id, scale_id, session_id) values ($1, $2, $3, $4)', [
          shopId,
          userId,
          scale,
          sessionId,
        ]);
      await insert();
      await expectPgError(insert(), '23505');
    });

    it("refuses another shop's scale", async () => {
      const mine = await newShop(pool);
      const other = await newShop(pool, 'Other shop');
      const theirScale = (await addScale(other.shopId, other.locationId)).rows[0].id;
      const { userId, sessionId } = await addUserAndSession(mine.shopId);
      await expectPgError(
        pool.query('insert into user_scale_preference (shop_id, user_id, scale_id, session_id) values ($1, $2, $3, $4)', [
          mine.shopId,
          userId,
          theirScale,
          sessionId,
        ]),
        '23503',
      );
    });
  });
});
