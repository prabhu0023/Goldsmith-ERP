/**
 * EP-19-S1: order copies, karigar jobs and job settlements store every weight as integer units of
 * 0.0001 g, with the allowance in whole basis points, checks on the figures and one settlement
 * per job. No money column on any of the three tables.
 */
import { gramsToUnits } from '@goldsmith/shared';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addKarigar, columnsOf, describeDb, expectPgError, newShop, type TestShop, testPool } from './db-test-helpers.js';

const units = (g: string): number => {
  const r = gramsToUnits(g);
  if (!r.ok) throw new Error(r.error);
  return r.units;
};

describeDb('EP-19-S1 order copy, job and settlement storage', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool();
  });
  afterAll(async () => {
    await pool.end();
  });

  const addJob = async (shop: TestShop, code = 'MO-2026-119') => {
    const karigarId = await addKarigar(pool, shop, `KG-${code}`);
    const { rows } = await pool.query<{ id: string }>(
      `insert into karigar_jobs (shop_id, code, karigar_id, target_gross_units, target_net_units, tolerance_units, gold_issued_units)
       values ($1, $2, $3, 800000, 720000, 5000, 1624000) returning id`,
      [shop.shopId, code, karigarId],
    );
    return { jobId: rows[0].id, karigarId };
  };

  const insertCopy = (
    shop: TestShop,
    job: { jobId: string; karigarId: string },
    values: { code?: string; qty?: number; gross?: number; tolerance?: number; gold?: number; allowanceBp?: number | null } = {},
  ) =>
    pool.query<{ id: string }>(
      `insert into order_copies (shop_id, code, job_id, karigar_id, brief, qty, purity, target_gross_units, target_net_units,
         tolerance_units, gold_issued_units, allowance_bp)
       values ($1, $2, $3, $4, 'Chettinad long haram', $5, '22K', $6, 720000, $7, $8, $9) returning id`,
      [
        shop.shopId,
        values.code ?? 'OC-2026-031',
        job.jobId,
        job.karigarId,
        values.qty ?? 2,
        values.gross ?? units('80.0000'),
        values.tolerance ?? units('0.5000'),
        values.gold ?? units('162.4000'),
        values.allowanceBp === undefined ? 70 : values.allowanceBp,
      ],
    );

  it('AC1: order_copies has the lead, design, brief, weights in units, allowance, karigar, dates and creator', async () => {
    const cols = await columnsOf(pool, 'order_copies');
    for (const c of ['lead_id', 'lead_item_id', 'design_id']) expect(cols[c]?.nullable, c).toBe(true);
    for (const c of ['target_gross_units', 'target_net_units', 'tolerance_units', 'gold_issued_units']) {
      expect(cols[c], c).toMatchObject({ type: 'bigint', nullable: false });
    }
    expect(cols.allowance_bp).toMatchObject({ type: 'integer', nullable: false });
    for (const c of ['brief', 'qty', 'purity', 'karigar_id', 'due_date', 'created_by', 'created_at']) expect(cols[c], c).toBeDefined();
    for (const table of ['order_copies', 'karigar_jobs', 'job_settlements']) {
      const names = Object.keys(await columnsOf(pool, table));
      expect(names.filter((n) => /price|rate|amount|inr|rupee|money|cost/.test(n)), table).toEqual([]);
    }
  });

  it('AC2: 80.0000 g, ± 0.5000 g and 162.4000 g are stored and read back as 800000, 5000 and 1624000', async () => {
    const shop = await newShop(pool);
    const copy = await insertCopy(shop, await addJob(shop));
    const { rows } = await pool.query('select target_gross_units, tolerance_units, gold_issued_units, allowance_bp from order_copies where id = $1', [
      copy.rows[0].id,
    ]);
    expect(rows[0]).toEqual({ target_gross_units: 800000, tolerance_units: 5000, gold_issued_units: 1624000, allowance_bp: 70 });
  });

  it('AC3: karigar_jobs has the order copy, title, figures, states, dates, stop flag, parcel, bench note, settled, cancelled and version', async () => {
    const cols = await columnsOf(pool, 'karigar_jobs');
    for (const c of [
      'order_copy_id',
      'title',
      'style',
      'qty',
      'purity',
      'karigar_id',
      'status',
      'sent_at',
      'due_date',
      'confirmed_date',
      'stopped',
      'parcel_id',
      'bench_note',
      'settled_at',
      'cancelled_at',
      'version',
    ]) {
      expect(cols[c], c).toBeDefined();
    }
    expect(cols.cancelled_at).toMatchObject({ type: 'timestamp with time zone', nullable: true });
  });

  it('AC4: job_settlements stores signed units, the allowance and the flag, and one row per job', async () => {
    const cols = await columnsOf(pool, 'job_settlements');
    for (const c of ['issued_units', 'net_returned_units', 'loss_units', 'allowed_loss_units']) {
      expect(cols[c], c).toMatchObject({ type: 'bigint', nullable: false });
    }
    expect(cols.allowance_bp).toMatchObject({ type: 'integer', nullable: false });
    expect(cols.flagged).toMatchObject({ type: 'boolean', nullable: false });
    expect(cols.settled_at).toMatchObject({ type: 'timestamp with time zone', nullable: false });
    const shop = await newShop(pool);
    const { jobId } = await addJob(shop);
    const settle = (loss: number) =>
      pool.query(
        `insert into job_settlements (shop_id, job_id, issued_units, net_returned_units, loss_units, allowance_bp,
           allowed_loss_units, flagged, settled_at, settled_by_name)
         values ($1, $2, 1624000, 1609000, $3, 70, 11368, true, now(), 'Sanjay Seth')`,
        [shop.shopId, jobId, loss],
      );
    await settle(15000);
    await expectPgError(settle(15000), '23505');
    const other = await addJob(shop, 'MO-2026-120');
    await pool.query(
      `insert into job_settlements (shop_id, job_id, issued_units, net_returned_units, loss_units, allowance_bp,
         allowed_loss_units, flagged, settled_at, settled_by_name)
       values ($1, $2, 1000000, 1000500, -500, 70, 7000, false, now(), 'Sanjay Seth')`,
      [shop.shopId, other.jobId],
    );
    const { rows } = await pool.query('select loss_units from job_settlements where job_id = $1', [other.jobId]);
    expect(rows[0].loss_units).toBe(-500);
  });

  it('AC5: 80.00005 g is refused by the conversion helper, and the checks refuse zero gross, negative gold and qty 0', async () => {
    expect(gramsToUnits('80.00005')).toEqual({ ok: false, error: 'Enter grams with up to four decimals, e.g. 12.3456' });
    const shop = await newShop(pool);
    const job = await addJob(shop);
    await expectPgError(insertCopy(shop, job, { gross: 0 }), '23514');
    await expectPgError(insertCopy(shop, job, { gold: -10000 }), '23514');
    await expectPgError(insertCopy(shop, job, { qty: 0 }), '23514');
    await expectPgError(insertCopy(shop, job, { tolerance: -1 }), '23514');
    await expectPgError(insertCopy(shop, job, { allowanceBp: -1 }), '23514');
    await expectPgError(insertCopy(shop, job, { allowanceBp: null }), '23502');
    const { rows } = await pool.query('select count(*)::int as n from order_copies where shop_id = $1', [shop.shopId]);
    expect(rows[0].n).toBe(0);
  });

  it('allows one cancel return per job in the pool ledger', async () => {
    const shop = await newShop(pool);
    const poolRow = await pool.query<{ id: string }>('insert into metal_pools (shop_id, balance_units) values ($1, 0) returning id', [shop.shopId]);
    const ret = (code: string) =>
      pool.query(
        `insert into pool_entries (shop_id, location_id, metal_pool_id, code, at, kind, delta_units, ref_type, ref_id, cause, actor_name)
         values ($1, $2, $3, $4, now(), 'returned', 1000, 'job', 'MO-2026-119', 'job_cancelled', 'Sanjay Seth')`,
        [shop.shopId, shop.locationId, poolRow.rows[0].id, code],
      );
    await ret('PL-001');
    await expectPgError(ret('PL-002'), '23505');
    await expectPgError(
      pool.query(
        `insert into pool_entries (shop_id, location_id, metal_pool_id, code, at, kind, delta_units, cause, actor_name)
         values ($1, $2, $3, 'PL-003', now(), 'opening', 1000, 'other', 'Sanjay Seth')`,
        [shop.shopId, shop.locationId, poolRow.rows[0].id],
      ),
      '23514',
    );
  });
});
