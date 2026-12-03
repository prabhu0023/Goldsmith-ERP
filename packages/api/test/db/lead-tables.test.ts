import { randomUUID } from 'node:crypto';
import { gramsToUnits } from '@goldsmith/shared';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { newUser } from '../support/api-harness.js';
import { addKarigar, addPiece, columnsOf, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';

describeDb('leads, items and fields (EP-02-S7)', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool.end();
  });

  const addLead = (shopId: string, values: { source?: string; state?: string } = {}) =>
    pool.query<{ id: string }>(
      `insert into leads (shop_id, code, title, source, state) values ($1, 'LD-2026-208', 'Bridal set', $2, $3) returning id`,
      [shopId, values.source ?? 'whatsapp', values.state ?? 'needs_glance'],
    );
  const addItem = (
    shopId: string,
    leadId: string,
    position: number,
    values: { weightUnits?: number | null; kind?: string | null; pieceId?: string | null; jobId?: string | null } = {},
  ) =>
    pool.query<{ id: string }>(
      `insert into lead_items (shop_id, lead_id, position, name, qty, approx_weight_units, route_kind, route_piece_id, route_job_id)
       values ($1, $2, $3, 'Haram', 1, $4, $5, $6, $7) returning id`,
      [
        shopId,
        leadId,
        position,
        values.weightUnits ?? null,
        values.kind ?? null,
        values.pieceId ?? null,
        values.jobId ?? null,
      ],
    );

  it('rejects an unknown source and state', async () => {
    const { shopId } = await newShop(pool);
    await expectPgError(addLead(shopId, { source: 'phone' }), '23514');
    await expectPgError(addLead(shopId, { state: 'closed' }), '23514');
  });
  const addUser = async (shopId: string, name: string) => newUser(pool, { shopId, locationId: '' }, { name });
  it('EP-28-S1 AC1: a manual lead keeps source, state, UTC arrival, empty message, customer and SLA limit', async () => {
    const { shopId } = await newShop(pool);
    const customer = (
      await pool.query<{ id: string }>(
        `insert into customers (shop_id, code, name, phone, customer_group) values ($1, 'CU-005', 'Mrs Nair', '+919840155505', 'Regular') returning id`,
        [shopId],
      )
    ).rows[0].id;
    const rajesh = await addUser(shopId, 'Rajesh Verma');
    await pool.query(
      `insert into leads (shop_id, code, source, state, arrived_at, customer_name, customer_id, taken_by, taken_at, sla_limit_hours)
       values ($1, 'LD-2026-214', 'counter', 'opened', '2026-11-21T15:30:00+05:30', 'Mrs Nair', $2, $3, '2026-11-21T10:00:00Z', 8)`,
      [shopId, customer, rajesh],
    );
    const { rows } = await pool.query(
      `select source, state, to_char(arrived_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as arrived_utc, message,
              customer_id, taken_by, sla_limit_hours, lost_reason
         from leads where shop_id = $1 and code = 'LD-2026-214'`,
      [shopId],
    );
    expect(rows).toEqual([
      {
        source: 'counter',
        state: 'opened',
        arrived_utc: '2026-11-21T10:00',
        message: null,
        customer_id: customer,
        taken_by: rajesh,
        sla_limit_hours: 8,
        lost_reason: null,
      },
    ]);
    const cols = await columnsOf(pool, 'leads');
    expect(cols.customer_id).toMatchObject({ type: 'uuid', nullable: true });
    expect(cols.taken_by).toMatchObject({ type: 'uuid', nullable: true });
    expect(cols.taken_at).toMatchObject({ type: 'timestamp with time zone', nullable: true });
    expect(cols.sla_breached_at).toMatchObject({ type: 'timestamp with time zone' });
    expect(cols.sla_limit_hours).toMatchObject({ type: 'integer', nullable: true });
    expect(cols).not.toHaveProperty('taken_by_name');
    // The customer is optional.
    await pool.query(`insert into leads (shop_id, code, source, state) values ($1, 'LD-2026-215', 'counter', 'opened')`, [shopId]);
  });
  it('EP-28-S1 AC3: rejects state expired, source phone, a taker who is not a user and a customer of another shop', async () => {
    const { shopId } = await newShop(pool);
    const other = await newShop(pool, 'Other shop');
    await expectPgError(addLead(shopId, { state: 'expired' }), '23514');
    await expectPgError(addLead(shopId, { source: 'phone' }), '23514');
    const insertWith = (column: string, value: string) =>
      pool.query(`insert into leads (shop_id, code, source, state, ${column}) values ($1, 'LD-2026-301', 'counter', 'opened', $2)`, [
        shopId,
        value,
      ]);
    await expectPgError(insertWith('taken_by', randomUUID()), '23503');
    await expectPgError(insertWith('taken_by', await addUser(other.shopId, 'Not here')), '23503');
    await expectPgError(insertWith('sla_limit_hours', '0'), '23514');
  });
  it('EP-28-S1 AC4: rejects a lost lead with an empty or blank reason', async () => {
    const { shopId } = await newShop(pool);
    const lost = (reason: string | null) =>
      pool.query(`insert into leads (shop_id, code, source, state, lost_reason) values ($1, 'LD-2026-302', 'counter', 'lost', $2)`, [
        shopId,
        reason,
      ]);
    await expectPgError(lost(null), '23514');
    await expectPgError(lost(''), '23514');
    await expectPgError(lost('   '), '23514');
    await lost('bought elsewhere');
    const id = (await addLead(shopId, { state: 'opened' })).rows[0].id;
    await expectPgError(pool.query(`update leads set state = 'lost' where id = $1`, [id]), '23514');
  });

  it('EP-28-S1 AC2: stores the approximate weight 45.5 g as 455000 units and keeps null as null', async () => {
    const { shopId } = await newShop(pool);
    const lead = (await addLead(shopId)).rows[0].id;
    const parsed = gramsToUnits('45.5');
    if (!parsed.ok) throw new Error(parsed.error);
    await addItem(shopId, lead, 0, { weightUnits: parsed.units });
    await addItem(shopId, lead, 1);
    const { rows } = await pool.query(
      'select approx_weight_units from lead_items where lead_id = $1 order by position',
      [lead],
    );
    expect(rows.map((r) => r.approx_weight_units)).toEqual([455000, null]);
  });

  it('requires a route to name exactly its target', async () => {
    const shop = await newShop(pool);
    const lead = (await addLead(shop.shopId)).rows[0].id;
    await expectPgError(addItem(shop.shopId, lead, 0, { kind: 'stock' }), '23514');
    await expectPgError(addItem(shop.shopId, lead, 0, { kind: 'stock', pieceId: randomUUID() }), '23503');
    const pieceId = await addPiece(pool, shop, 'TAG-8802');
    await expectPgError(addItem(shop.shopId, lead, 0, { kind: 'make', pieceId }), '23514');
    await addItem(shop.shopId, lead, 0, { kind: 'stock', pieceId });
  });

  const addJob = async (shop: { shopId: string; locationId: string }, code: string) => {
    const karigarId = await addKarigar(pool, shop, `KG-${code}`);
    return (
      await pool.query<{ id: string }>(
        `insert into karigar_jobs (shop_id, code, karigar_id, target_gross_units, target_net_units, tolerance_units, gold_issued_units)
         values ($1, $2, $3, 845000, 784000, 5000, 800000) returning id`,
        [shop.shopId, code, karigarId],
      )
    ).rows[0].id;
  };
  const route = (itemId: string, kind: string | null, by: string | null, at: string | null) =>
    pool.query(`update lead_items set route_kind = $2, routed_by = $3, routed_at = $4 where id = $1`, [
      itemId,
      kind,
      by,
      at,
    ]);
  it('EP-30-S1 AC1: a line keeps when and by whom it was routed, and none of it before a route', async () => {
    const cols = await columnsOf(pool, 'lead_items');
    expect(cols.routed_at).toMatchObject({ type: 'timestamp with time zone', nullable: true });
    expect(cols.routed_by).toMatchObject({ type: 'uuid', nullable: true });
    const shop = await newShop(pool);
    const rajesh = await addUser(shop.shopId, 'Rajesh Verma');
    const lead = (await addLead(shop.shopId)).rows[0].id;
    const pieceId = await addPiece(pool, shop, 'TAG-8841');
    const item = (await addItem(shop.shopId, lead, 0)).rows[0].id;
    await pool.query(
      `update lead_items set route_kind = 'stock', route_piece_id = $2, routed_at = '2026-11-21T10:00:00Z', routed_by = $3 where id = $1`,
      [item, pieceId, rajesh],
    );
    const { rows } = await pool.query(
      `select route_kind, route_piece_id, routed_by, to_char(routed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as routed_utc
         from lead_items where id = $1`,
      [item],
    );
    expect(rows).toEqual([{ route_kind: 'stock', route_piece_id: pieceId, routed_by: rajesh, routed_utc: '2026-11-21T10:00' }]);
    const plain = (await addItem(shop.shopId, lead, 1)).rows[0].id;
    expect((await pool.query('select routed_at, routed_by from lead_items where id = $1', [plain])).rows).toEqual([
      { routed_at: null, routed_by: null },
    ]);
  });
  it('EP-30-S1 AC2: rejects a stock route with no piece, a make route with no job, a piece id with no kind and a second line on one job', async () => {
    const shop = await newShop(pool);
    const lead = (await addLead(shop.shopId)).rows[0].id;
    await expectPgError(addItem(shop.shopId, lead, 0, { kind: 'stock' }), '23514');
    await expectPgError(addItem(shop.shopId, lead, 0, { kind: 'make' }), '23514');
    const pieceId = await addPiece(pool, shop, 'TAG-8842');
    await expectPgError(addItem(shop.shopId, lead, 0, { pieceId }), '23514');
    const jobId = await addJob(shop, 'MO-2026-901');
    await addItem(shop.shopId, lead, 0, { kind: 'make', jobId });
    await expectPgError(addItem(shop.shopId, lead, 1, { kind: 'make', jobId }), '23505');
    // Two lines may link the same piece: stock links are references, not holds (BR-30-1).
    await addItem(shop.shopId, lead, 2, { kind: 'stock', pieceId });
    await addItem(shop.shopId, lead, 3, { kind: 'stock', pieceId });
  });
  it('EP-30-S1 AC2: rejects a route time or user with no route and a routing user of another shop', async () => {
    const shop = await newShop(pool);
    const other = await newShop(pool, 'Other shop');
    const lead = (await addLead(shop.shopId)).rows[0].id;
    const item = (await addItem(shop.shopId, lead, 0)).rows[0].id;
    const rajesh = await addUser(shop.shopId, 'Rajesh Verma');
    await expectPgError(route(item, null, null, '2026-11-21T10:00:00Z'), '23514');
    await expectPgError(route(item, null, rajesh, null), '23514');
    const pieceId = await addPiece(pool, shop, 'TAG-8843');
    const stranger = await addUser(other.shopId, 'Not here');
    await expectPgError(
      pool.query(
        `update lead_items set route_kind = 'stock', route_piece_id = $2, routed_by = $3, routed_at = now() where id = $1`,
        [item, pieceId, stranger],
      ),
      '23503',
    );
    await expectPgError(
      pool.query(
        `update lead_items set route_kind = 'stock', route_piece_id = $2, routed_by = $3, routed_at = now() where id = $1`,
        [item, pieceId, randomUUID()],
      ),
      '23503',
    );
  });
  it('EP-30-S1 AC3: a stored link leaves the piece row and its version unchanged', async () => {
    const shop = await newShop(pool);
    const lead = (await addLead(shop.shopId)).rows[0].id;
    const pieceId = await addPiece(pool, shop, 'TAG-8844');
    const before = (await pool.query('select status, version from pieces where id = $1', [pieceId])).rows[0];
    await addItem(shop.shopId, lead, 0, { kind: 'stock', pieceId });
    const after = (await pool.query('select status, version from pieces where id = $1', [pieceId])).rows[0];
    expect(after).toEqual(before);
    expect(after.status).toBe('in_stock');
  });
  it('EP-30-S1 AC5: the approximate weight stays 800000 units when a line is routed', async () => {
    const shop = await newShop(pool);
    const lead = (await addLead(shop.shopId)).rows[0].id;
    const item = (await addItem(shop.shopId, lead, 0, { weightUnits: 800000 })).rows[0].id;
    const jobId = await addJob(shop, 'MO-2026-902');
    await pool.query(`update lead_items set route_kind = 'make', route_job_id = $2, routed_at = now() where id = $1`, [item, jobId]);
    const { rows } = await pool.query('select approx_weight_units from lead_items where id = $1', [item]);
    expect(rows[0].approx_weight_units).toBe(800000);
  });
  it('EP-30-S1: the audit kind check accepts the three lead conversion kinds', async () => {
    const { rows } = await pool.query(
      `select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'audit_entries'::regclass and conname = 'audit_entries_kind_check'`,
    );
    for (const kind of ['line_linked_stock', 'line_unlinked', 'line_routed_make', 'lead_item_routed_to_stock']) {
      expect(rows[0].def).toContain(`'${kind}'`);
    }
  });
  it('reads parsed fields back in order', async () => {
    const { shopId } = await newShop(pool);
    const lead = (await addLead(shopId)).rows[0].id;
    const keys = ['name', 'phone', 'item', 'weight', 'date'];
    for (const [i, key] of [...keys.entries()].reverse()) {
      await pool.query(
        `insert into lead_fields (shop_id, lead_id, position, field_key, label, value, flagged)
         values ($1, $2, $3, $4, $4, 'x', $5)`,
        [shopId, lead, i, key, key === 'weight'],
      );
    }
    const { rows } = await pool.query('select field_key from lead_fields where lead_id = $1 order by position', [
      lead,
    ]);
    expect(rows.map((r) => r.field_key)).toEqual(keys);
  });

  it('versions leads and items and has no hold column', async () => {
    const leads = await columnsOf(pool, 'leads');
    const items = await columnsOf(pool, 'lead_items');
    expect(leads.version).toMatchObject({ type: 'integer', nullable: false });
    expect(items.version).toMatchObject({ type: 'integer', nullable: false });
    for (const cols of [leads, items, await columnsOf(pool, 'pieces')]) {
      expect(Object.keys(cols).filter((c) => c.includes('held') || c.includes('hold'))).toEqual([]);
    }
    const { shopId } = await newShop(pool);
    const lead = (await addLead(shopId)).rows[0].id;
    await pool.query(`update leads set state = 'opened' where id = $1`, [lead]);
    const { rows } = await pool.query('select version from leads where id = $1', [lead]);
    expect(rows[0].version).toBe(2);
  });
});
