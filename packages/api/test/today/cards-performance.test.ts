/**
 * EP-31-S1 AC5: with 40 parcels, 60 leads and 10 open problems, Read Today cards answers in under
 * 2 seconds, through the production app over HTTP.
 */
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newParcelShop, type ParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { cardsOf } from './today-test-helpers.js';
describeDb('EP-31-S1 AC5 Read Today cards with a busy pipeline', () => {
  let h: Harness;
  let s: ParcelShop;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
    s = await newParcelShop(h);
    const { shopId, locationId } = s.shop;
    await h.pool.query(
      `insert into parcels (shop_id, location_id, code, karigar_id, arrived_at, status, verdict, gap_net_units, stopped_at)
       select $1, $2, 'BATCH-2026-' || lpad(g::text, 3, '0'), $3, timestamptz '2026-11-01Z' + g * interval '1 hour',
              case when g % 4 = 0 then 'stopped' else 'open' end,
              case when g % 4 = 0 then 'mismatch' else 'incomplete' end,
              case when g % 4 = 0 then -1380 end,
              case when g % 4 = 0 then timestamptz '2026-11-20Z' end
         from generate_series(1, 40) g`,
      [shopId, locationId, s.karigarId],
    );
    await h.pool.query(
      `insert into leads (shop_id, code, title, source, state, arrived_at, customer_name)
       select $1, 'LD-2026-' || lpad(g::text, 3, '0'), 'Lead ' || g, 'whatsapp', 'opened',
              timestamptz '2026-11-21T10:00:00Z' - (g % 12 + 1) * interval '1 hour', 'Customer ' || g
         from generate_series(1, 60) g`,
      [shopId],
    );
    await h.pool.query(
      `insert into pieces (shop_id, location_id, tag_no, name, status, gross_units, stone_units)
       select $1, $2, 'TAG-' || (9000 + g), 'Piece ' || g, 'in_stock', 400000, 30000 from generate_series(1, 10) g`,
      [shopId, locationId],
    );
    await h.pool.query(
      `insert into problems (shop_id, code, target_kind, piece_id, text, raised_by_name, raised_by_role, raised_at, status)
       select $1, 'PR-' || lpad((row_number() over ())::text, 3, '0'), 'piece', p.id, 'Stamp does not match', 'Rajesh Verma', 'staff',
              timestamptz '2026-11-21Z', 'open'
         from pieces p where p.shop_id = $1`,
      [shopId],
    );
  }, 60_000);
  afterAll(async () => {
    await h?.close();
  });
  it('answers in under 2 seconds with every kind of card', async () => {
    const start = performance.now();
    const cards = await cardsOf(h, s.staff);
    expect(performance.now() - start).toBeLessThan(2000);
    // 3 lead cards and the rest card, 10 piece problems, 10 stopped and 30 open parcels.
    expect(cards).toHaveLength(4 + 10 + 40);
    expect(cards.filter((c) => c.kind === 'more_leads')).toHaveLength(1);
  }, 30_000);
});
