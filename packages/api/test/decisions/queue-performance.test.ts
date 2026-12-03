/**
 * EP-32-S1 AC5: with 40 parcels, 60 leads, 30 open jobs and 10 open problems in the pipeline the
 * queue answers in under 2 seconds. The rows are written by SQL, in bulk.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, SERVER_NOW } from '../support/api-harness.js';
import { newDecisionsShop, queueOf, readQueue, startDecisionsHarness } from './decisions-test-helpers.js';

describeDb('EP-32-S1 AC5 the queue answers fast', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('answers in under 2000 ms with 40 mismatched parcels, 60 late leads, 30 overdue jobs and 10 open problems', async () => {
    const s = await newDecisionsShop(h);
    const { shopId, locationId } = s.shop;
    await h.pool.query(
      `insert into parcels (shop_id, location_id, code, karigar_id, arrived_at, status, stage, verdict, gap_net_units, stopped_at)
       select $1, $2, 'BATCH-2026-' || lpad(n::text, 3, '0'), $3, $4::timestamptz, 'stopped', 3, 'mismatch', -100 - n, $4::timestamptz - make_interval(mins => n)
         from generate_series(1, 40) n`,
      [shopId, locationId, s.karigarId, SERVER_NOW],
    );
    await h.pool.query(
      `insert into parcel_weighings (shop_id, location_id, parcel_id, position, label, gross_units, stone_units)
       select shop_id, location_id, id, 1, 'Whole parcel', 1000000, 0 from parcels where shop_id = $1`,
      [shopId],
    );
    await h.pool.query(
      `insert into pieces (shop_id, location_id, tag_no, name, status, gross_units, stone_units, parcel_id)
       select shop_id, location_id, 'T-' || code || '-' || k, 'Piece', 'with_owner', 100000, 0, id
         from parcels, generate_series(1, 3) k where shop_id = $1`,
      [shopId],
    );
    await h.pool.query(
      `insert into leads (shop_id, code, title, source, state, arrived_at, customer_name, phone)
       select $1, 'LD-2026-' || lpad(n::text, 3, '0'), 'Lead ' || n, 'whatsapp', 'needs_glance', $2::timestamptz - interval '20 hours', 'Customer', '+91 90000 00001'
         from generate_series(1, 60) n`,
      [shopId, SERVER_NOW],
    );
    await h.pool.query(
      `insert into karigar_jobs (shop_id, code, karigar_id, title, qty, status, sent_at, due_date, target_gross_units, target_net_units,
                                 tolerance_units, gold_issued_units)
       select $1, 'MO-2026-' || lpad(n::text, 3, '0'), $2, 'Job ' || n, 1, 'sent', $3::timestamptz - interval '20 days', $3::timestamptz - interval '5 days',
              100000, 90000, 500, 100000
         from generate_series(1, 30) n`,
      [shopId, s.karigarId, SERVER_NOW],
    );
    await h.pool.query(
      `insert into problems (shop_id, code, target_kind, job_id, text, raised_by_name, raised_by_role, raised_at, status)
       select shop_id, 'PR-' || lpad(row_number() over (order by code)::text, 3, '0'), 'job', id, 'Stone cracked', 'Mahesh Soni', 'karigar', $2::timestamptz, 'open'
         from karigar_jobs where shop_id = $1 and code <= 'MO-2026-010'`,
      [shopId, SERVER_NOW],
    );
    const started = performance.now();
    const res = await readQueue(h, s);
    const took = performance.now() - started;
    expect(res.status).toBe(200);
    expect(took).toBeLessThan(2000);
    const q = await queueOf(h, s);
    // 40 mismatched parcels + 10 problems + the late-leads and overdue-jobs cards.
    expect({ blockingCount: q.blockingCount, lateCount: q.lateCount, total: q.total }).toEqual({ blockingCount: 50, lateCount: 2, total: 52 });
  }, 60_000);
});
