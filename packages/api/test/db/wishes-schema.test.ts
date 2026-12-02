/**
 * EP-33-S1 schema: one wish per customer, occasion and year; versioned wish templates seeded per
 * shop; the wish sender slots on EP-12 sender identities; the checks; the seeded history; and the
 * month-and-day customer indexes (EP-33-S2).
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { seedPrototype } from '../../src/db/seed/seed-database.js';
import { MemoryStorage } from '../../src/files/memory-storage.js';
import { columnsOf, createTempDatabase, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';
describeDb('EP-33 wishes schema', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(2);
  });
  afterAll(async () => {
    await pool.end();
  });
  const addCustomer = async (shopId: string, n = 1): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        `insert into customers (shop_id, code, name, phone, customer_group) values ($1, $2, 'Ravi Kumar', $3, 'Regular') returning id`,
        [shopId, `CU-0${n}`, `+91 98400 0000${n}`],
      )
    ).rows[0].id;
  const addWish = (shopId: string, customerId: string, over: { kind?: string; year?: number; status?: string } = {}) =>
    pool.query(
      `insert into wishes (shop_id, code, at, customer_id, kind, occasion_year, delivery_status)
       values ($1, $2, now(), $3, $4, $5, $6)`,
      [
        shopId,
        `WS-${randomUUID().slice(0, 8)}`,
        customerId,
        over.kind ?? 'birthday',
        over.year ?? 2026,
        over.status ?? 'queued',
      ],
    );
  const addSender = (shopId: string, ref: string, slot: number | null) =>
    pool.query(
      `insert into whatsapp_sender_identities (shop_id, display_name, phone_e164, provider_account_ref, wish_sender_slot)
       values ($1, $2, '+919800000001', $2, $3)`,
      [shopId, ref, slot],
    );
  it('EP-33-S1 AC1: wishes hold the occasion year, sender, template, times and status; one per customer, occasion and year', async () => {
    const cols = await columnsOf(pool, 'wishes');
    expect(Object.keys(cols)).toEqual(
      expect.arrayContaining([
        'kind',
        'occasion_year',
        'sender_identity_id',
        'template_id',
        'template_version',
        'queued_at',
        'sent_at',
        'provider_message_id',
        'delivery_status',
        'failure_reason',
        'sent_by_user_id',
      ]),
    );
    expect(cols.occasion_year.nullable).toBe(false);
    expect(cols.queued_at.nullable).toBe(false);
    expect(cols.delivery_status.default).toBe("'queued'::text");
    const { shopId } = await newShop(pool, 'Wishes AC1');
    const customerId = await addCustomer(shopId);
    await addWish(shopId, customerId);
    await expectPgError(addWish(shopId, customerId), '23505');
    await addWish(shopId, customerId, { kind: 'anniversary' });
    await addWish(shopId, customerId, { year: 2027 });
  });
  it('EP-33-S1 AC2: a new shop has version 1 of the birthday and anniversary messages', async () => {
    const { shopId } = await newShop(pool, 'Wishes AC2');
    const { rows } = await pool.query(
      `select occasion, text, version, provider_template_name, edited_by, edited_at
         from wish_templates where shop_id = $1 order by occasion`,
      [shopId],
    );
    expect(rows.map(({ edited_at, ...r }) => r)).toEqual([
      {
        occasion: 'anniversary',
        text: 'Happy anniversary {name}! Warm wishes from all of us at Jai Gulab Dev. Do visit, we would love to show you something special.',
        version: 1,
        provider_template_name: 'wish_anniversary',
        edited_by: null,
      },
      {
        occasion: 'birthday',
        text: 'Happy birthday {name}! Warm wishes from all of us at Jai Gulab Dev. Do visit — we would love to show you something special.',
        version: 1,
        provider_template_name: 'wish_birthday',
        edited_by: null,
      },
    ]);
    for (const r of rows) expect(r.edited_at).toBeInstanceOf(Date);
    await expectPgError(
      pool.query(
        `insert into wish_templates (shop_id, occasion, text, version, provider_template_name) values ($1, 'birthday', 'x {name}', 1, 'wish_birthday')`,
        [shopId],
      ),
      '23505',
    );
  });
  it('EP-33-S1 AC3: sender identities have at most two wish slots, a wish name, active, one default and a version', async () => {
    const cols = await columnsOf(pool, 'whatsapp_sender_identities');
    expect(Object.keys(cols)).toEqual(
      expect.arrayContaining(['linked_user_id', 'active', 'wish_sender_slot', 'wish_display_name', 'wish_default', 'version']),
    );
    expect(cols.active.default).toBe('true');
    expect(cols.linked_user_id.nullable).toBe(true);
    const { shopId } = await newShop(pool, 'Wishes AC3');
    await addSender(shopId, 'pn-1', 1);
    await addSender(shopId, 'pn-2', 2);
    await expectPgError(addSender(shopId, 'pn-3', 3), '23514');
    await expectPgError(addSender(shopId, 'pn-4', 1), '23505');
    await addSender(shopId, 'pn-5', null);
    await expectPgError(
      pool.query(`update whatsapp_sender_identities set wish_default = true where shop_id = $1 and wish_sender_slot is null`, [shopId]),
      '23514',
    );
    await pool.query(`update whatsapp_sender_identities set wish_default = true where shop_id = $1 and wish_sender_slot = 1`, [
      shopId,
    ]);
    await expectPgError(
      pool.query(`update whatsapp_sender_identities set wish_default = true where shop_id = $1 and wish_sender_slot = 2`, [
        shopId,
      ]),
      '23505',
    );
    const { rows } = await pool.query(
      `select version from whatsapp_sender_identities where shop_id = $1 and wish_sender_slot = 1`,
      [shopId],
    );
    expect(rows[0].version).toBe(2);
  });
  it('EP-33-S1 AC4: an unknown occasion, an unknown status and an unknown customer are refused', async () => {
    const { shopId } = await newShop(pool, 'Wishes AC4');
    const customerId = await addCustomer(shopId);
    await expectPgError(addWish(shopId, customerId, { kind: 'christmas' }), '23514');
    await expectPgError(addWish(shopId, customerId, { status: 'read' }), '23514');
    await expectPgError(addWish(shopId, randomUUID()), '23503');
  });
  it('EP-33-S2: customers have month-and-day indexes on dob and anniversary', async () => {
    const { rows } = await pool.query(
      `select indexname from pg_indexes where tablename = 'customers' and indexname like '%month_day' order by indexname`,
    );
    expect(rows.map((r) => r.indexname)).toEqual(['customers_anniversary_month_day', 'customers_dob_month_day']);
  });
});
describeDb('EP-33 wishes seed', () => {
  let temp: Awaited<ReturnType<typeof createTempDatabase>>;
  let pool: pg.Pool;
  beforeAll(async () => {
    temp = await createTempDatabase();
    pool = createPool(temp.url, 2);
    await migrate(pool, new URL('../../migrations/', import.meta.url));
    await seedPrototype(pool, {
      appEnv: 'development',
      now: new Date('2030-03-04T05:06:07.000Z'),
      storage: new MemoryStorage(),
      log: () => {},
    });
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
    await temp?.drop();
  });
  describe('history', () => {
    it('EP-33-S1 AC5: seeded wishes have the Asia/Kolkata year of their time and status sent', async () => {
      const { rows } = await pool.query(
        `select code, occasion_year, extract(year from (at at time zone 'Asia/Kolkata'))::int as at_year,
                delivery_status, queued_at = at as queued_at_is_at, sent_at = at as sent_at_is_at
           from wishes order by code`,
      );
      expect(rows).toHaveLength(4);
      for (const r of rows) {
        expect(r.code).toMatch(/^WS-/);
        expect(r.occasion_year).toBe(r.at_year);
        expect(r).toMatchObject({ delivery_status: 'sent', queued_at_is_at: true, sent_at_is_at: true });
      }
    });
  });
});
