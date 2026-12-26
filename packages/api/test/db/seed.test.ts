import { type AppState, DEMO_BASE, gramsToUnits, unitsToGrams } from '@goldsmith/shared';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { nextCode } from '../../src/db/codes.js';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { withDemoCategories } from '../../src/db/seed/demo-categories.js';
import { loadPrototypeState } from '../../src/db/seed/prototype-loader.js';
import { countRows, SeedRefusedError, seedPrototype } from '../../src/db/seed/seed-database.js';
import { loadShopContext } from '../../src/db/shop-context.js';
import { MemoryStorage } from '../../src/files/memory-storage.js';
import { createTempDatabase, describeDb } from './db-test-helpers.js';

const display = (g: number): string => {
  const r = gramsToUnits(String(g));
  if (!r.ok) throw new Error(r.error);
  return unitsToGrams(r.units);
};

/** Fixed load time, so the demo-time shift (S13 AC6) is checked exactly. */
const NOW = new Date('2030-03-04T05:06:07.000Z');
describeDb('prototype seed (EP-02-S13)', () => {
  let temp: Awaited<ReturnType<typeof createTempDatabase>>;
  let pool: pg.Pool;
  let state: AppState;
  let counts: Record<string, number>;
  const seedLog: string[] = [];
  const storage = new MemoryStorage();
  beforeAll(async () => {
    temp = await createTempDatabase();
    pool = createPool(temp.url, 2);
    await migrate(pool, new URL('../../migrations/', import.meta.url));
    // The seed files every prototype kind under the owner's five categories before it writes.
    state = withDemoCategories(await loadPrototypeState()).state;
    counts = await seedPrototype(pool, { appEnv: 'development', now: NOW, storage, log: (l) => seedLog.push(l) });
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
    await temp?.drop();
  });

  const codes = async (sql: string) => (await pool.query(sql)).rows;

  it('loads the parcels, karigars, staff and scales of the prototype', async () => {
    expect((await codes('select code from parcels order by code')).map((r) => r.code)).toEqual([
      'BATCH-2026-041',
      'BATCH-2026-043',
      'BATCH-2026-044',
      'BATCH-2026-045',
      'BATCH-2026-046',
    ]);
    expect(await codes('select code, name from karigars order by code')).toEqual([
      { code: 'KG-01', name: 'Lakshmi Devi' },
      { code: 'KG-02', name: 'Mahesh Soni' },
      { code: 'KG-04', name: 'Vijay Kumar' },
    ]);
    expect((await codes('select code from staff_members order by code')).map((r) => r.code)).toEqual([
      'ST-01',
      'ST-02',
      'ST-03',
    ]);
    // QC (the staff setting): Rajesh Verma does the check, Deepak Rao is normal staff, the owner is never set.
    expect(await codes(`select code, can_qc from users where role <> 'karigar' order by code`)).toEqual([
      { code: 'ST-01', can_qc: true },
      { code: 'ST-02', can_qc: false },
      { code: 'ST-03', can_qc: false },
    ]);
    expect(
      await codes('select code, name, readability_units, capacity_units, status, version, counter_key from scales order by code'),
    ).toEqual([
      // EP-14-S2 AC1: the two scales, active, version 1, no counter yet.
      { code: 'SC-BENCH', name: 'Bench balance', readability_units: 1, capacity_units: 6000000, status: 'active', version: 1, counter_key: null },
      { code: 'SC-PLAT', name: 'Platform scale', readability_units: 100, capacity_units: 300000000, status: 'active', version: 1, counter_key: null },
    ]);
  });

  it('seeds customers with normalised phones, status active and no money (EP-17-S1, S2)', async () => {
    const rows = await codes(
      'select code, phone, status, version, budget_inr, spent_inr from customers order by code',
    );
    expect(rows).toHaveLength(state.customers.length);
    for (const row of rows) {
      expect(row.phone).toMatch(/^\+91[0-9]{10}$/);
      expect(row).toMatchObject({ status: 'active', version: 1, budget_inr: null, spent_inr: null });
    }
    const events = await codes(
      `select c.code, e.kind, e.source, e.recorded_by, e.at from consent_events e
         join customers c on c.id = e.customer_id order by c.code`,
    );
    const optedIn = state.customers.filter((c) => c.optedIn).map((c) => c.id);
    expect(events.map((e) => e.code)).toEqual(optedIn.sort());
    for (const e of events) expect(e).toMatchObject({ kind: 'opt_in', source: 'import', recorded_by: null, at: NOW });
  });
  it('counts one row per prototype record', () => {
    const childCount = <T>(list: T[], of: (x: T) => unknown[]) => list.reduce((n, x) => n + of(x).length, 0);
    expect(counts).toMatchObject({
      shops: 1,
      locations: 1,
      settings: 1,
      scales: state.scales.length,
      karigars: 3,
      karigar_specialties: 5,
      categories: 10,
      category_sub_types: 12,
      styles: 8,
      purities: 4,
      inclusion_types: 12,
      specialties: 7,
      set_types: 4,
      staff_members: 3,
      users: 6,
      seller_sales_counts: 3,
      customers: 8,
      consent_events: state.customers.filter((c) => c.optedIn).length,
      customer_history: childCount(state.customers, (c) => c.history),
      pieces: 92,
      piece_edits: state.edits.length,
      parcels: 5,
      parcel_weighings: childCount(state.parcels, (p) => p.weighings),
      parcel_manifest_rows: childCount(state.parcels, (p) => p.manifest),
      parcel_qc_ticks: childCount(state.parcels, (p) => p.qcDone),
      leads: 11,
      lead_items: childCount(state.leads, (l) => l.items),
      lead_fields: childCount(state.leads, (l) => l.fields),
      karigar_jobs: 9,
      order_copies: state.orderCopies.length,
      // EP-09-S13: the four bundled images, attached wherever the prototype used them.
      stored_files: 4,
      attachments:
        childCount(state.pieces, (p) => [...new Set(p.photos)]) +
        childCount(state.orderCopies, (o) => [...new Set(o.refImages)]) +
        state.jobs.filter((j) => j.refImage !== null).length,
      metal_pools: 1,
      pool_entries: state.pool.ledger.length,
      problems: state.problems.length,
      scrap_requests: state.scrapRequests.length,
      stock_outs: 8,
      stock_out_pieces: 23,
      audit_entries: 3,
      broadcasts: 0,
      wishes: 4,
    });
    expect(counts.pieces).toBe(state.pieces.length);
    expect(counts.leads).toBe(state.leads.length);
    expect(counts.karigar_jobs).toBe(state.jobs.length);
  });

  it('EP-26-S1 AC5: joins every billed seed piece to its SO- row, with the seller as a user, and continues at SO-109', async () => {
    const billed = await codes(
      `select p.tag_no, s.code, u.name as seller, a.name as actor from pieces p
         join stock_outs s on s.id = p.stock_out_id
         join users u on u.id = s.seller_user_id
         join users a on a.id = s.actor_user_id
        where p.status = 'billed' order by p.tag_no`,
    );
    expect(billed.length).toBe(state.pieces.filter((p) => p.status === 'billed').length);
    for (const row of billed) expect(row.code).toMatch(/^SO-1\d\d$/);
    for (const so of state.stockOuts) {
      const stored = await codes(`select u.name as seller from stock_outs s join users u on u.id = s.seller_user_id where s.code = '${so.id}'`);
      expect(stored).toEqual([{ seller: so.sellerName }]);
    }
    const counted = await codes(
      `select u.name, c.sales_count from seller_sales_counts c join users u on u.id = c.user_id`,
    );
    const byName = (a: [string, unknown], b: [string, unknown]) => (a[0] < b[0] ? -1 : 1);
    expect(counted.map((r): [string, unknown] => [r.name, r.sales_count]).sort(byName)).toEqual(
      state.staff.map((st): [string, unknown] => [st.name, st.salesCount]).sort(byName),
    );
    const client = await pool.connect();
    try {
      const ctx = await loadShopContext(client, (await codes('select id from shops'))[0].id);
      expect(await nextCode(client, ctx, { table: 'stock_outs', prefix: 'SO', pad: 3 })).toBe('SO-109');
    } finally {
      client.release();
    }
  });
  it('EP-27-S1: the seeded request SR-101 names Rajesh Verma as a user and is pending, so a new one continues at SR-102', async () => {
    const rows = await codes(
      `select sr.code, sr.status, u.name as requester, sr.decided_by_id, sr.pool_entry_code
         from scrap_requests sr join users u on u.id = sr.requested_by_id order by sr.code`,
    );
    expect(rows).toEqual([{ code: 'SR-101', status: 'pending', requester: 'Rajesh Verma', decided_by_id: null, pool_entry_code: null }]);
    expect(rows.length).toBe(state.scrapRequests.length);
    const client = await pool.connect();
    try {
      const ctx = await loadShopContext(client, (await codes('select id from shops'))[0].id);
      expect(await nextCode(client, ctx, { table: 'scrap_requests', prefix: 'SR', pad: 3 })).toBe('SR-102');
    } finally {
      client.release();
    }
  });
  const names = async (table: string) =>
    (await codes(`select code, name, status from ${table} order by sort_order`)).map((r) => {
      expect(r.status).toBe('active');
      return r.name as string;
    });
  it('EP-15-S2 AC1: seeds the four purities in order with label and fineness', async () => {
    expect(await codes('select code, label, fineness, status from purities order by sort_order')).toEqual([
      { code: 'PUR-001', label: '24K', fineness: 999, status: 'active' },
      { code: 'PUR-002', label: '22K', fineness: 916, status: 'active' },
      { code: 'PUR-003', label: '18K', fineness: 750, status: 'active' },
      { code: 'PUR-004', label: '14K', fineness: 585, status: 'active' },
    ]);
  });
  it('EP-15-S2 AC2: seeds the seven styles and specialties in prototype order', async () => {
    const seven = ['Chettinad', 'Temple', 'Kundan', 'Polki', 'Antique', 'Jadau', 'Meenakari'];
    expect(await names('specialties')).toEqual(seven);
    expect((await names('styles')).slice(0, 7)).toEqual(seven);
  });
  it('EP-15: seeds the default categories first, with Light, Exclusive and Kundan under the four that have them', async () => {
    expect((await names('categories')).slice(0, 5)).toEqual(['Chettinad', 'Semi Nakas', 'E.F', 'Cash', 'Nakas']);
    expect(await codes('select code from categories order by sort_order limit 5')).toEqual(
      ['CAT-001', 'CAT-002', 'CAT-003', 'CAT-004', 'CAT-005'].map((code) => ({ code })),
    );
    const rows = await codes(
      `select c.name as category, string_agg(s.name, ', ' order by s.sort_order) as sub_types, min(s.code) as first_code
         from categories c join category_sub_types s on s.category_id = c.id group by c.name, c.sort_order order by c.sort_order`,
    );
    expect(rows).toEqual(
      [
        ['Semi Nakas', 'SUB-001'],
        ['E.F', 'SUB-004'],
        ['Cash', 'SUB-007'],
        ['Nakas', 'SUB-010'],
      ].map(([category, first_code]) => ({ category, sub_types: 'Light, Exclusive, Kundan', first_code })),
    );
  });
  it('EP-15: seeds the five touch-estimate categories the five do not hold after them, flat, so the eight are all there', async () => {
    expect((await names('categories')).slice(5)).toEqual([
      'Light weight semi Nakas',
      'Light weight semi Nakas with casting',
      'Semi Nakas Special',
      'Semi Nakas With EF',
      'Deep Nakas',
    ]);
    expect(await codes('select code from categories order by sort_order offset 5')).toEqual(
      ['CAT-006', 'CAT-007', 'CAT-008', 'CAT-009', 'CAT-010'].map((code) => ({ code })),
    );
    expect(await codes(`select count(*)::int as n from category_sub_types s join categories c on c.id = s.category_id where c.sort_order > 5`)).toEqual([{ n: 0 }]);
    expect(await codes(`select count(*)::int as n from pieces p join categories c on c.id = p.category_id where c.sort_order > 5`)).toEqual([{ n: 0 }]);
    const eight = await names('categories');
    for (const name of ['Light weight semi Nakas', 'Light weight semi Nakas with casting', 'Semi Nakas', 'Semi Nakas Special', 'Semi Nakas With EF', 'Chettinad', 'Nakas', 'Deep Nakas']) {
      expect(eight).toContain(name);
    }
  });
  it('seeds the owner\'s five categories first and every one active: no prototype kind is a category', async () => {
    expect((await names('categories')).slice(0, 5)).toEqual(['Chettinad', 'Semi Nakas', 'E.F', 'Cash', 'Nakas']);
    expect(await codes(`select count(*)::int as n from categories where status <> 'active'`)).toEqual([{ n: 0 }]);
    // Every piece and manifest row is filed under one of them; a sub-type always belongs to the piece's category.
    expect(await codes(`select count(*)::int as n from pieces where category_id is null`)).toEqual([{ n: 0 }]);
    expect(await codes(`select distinct kind from pieces order by kind`)).toEqual(
      ['Cash', 'Chettinad', 'E.F', 'Nakas', 'Semi Nakas'].map((kind) => ({ kind })),
    );
    expect(await codes(`select distinct kind from parcel_manifest_rows order by kind`)).toEqual(
      ['Cash', 'Chettinad', 'E.F', 'Nakas', 'Semi Nakas'].map((kind) => ({ kind })),
    );
    expect(
      await codes(
        `select count(*)::int as n from pieces p join category_sub_types s on s.id = p.sub_type_id where s.category_id <> p.category_id`,
      ),
    ).toEqual([{ n: 0 }]);
    // Chettinad has no sub-types; the other four are used (3 + 2 + 3 + 2 sub-types in the demo pieces).
    expect(await codes(`select count(*)::int as n from pieces p join categories c on c.id = p.category_id where c.name = 'Chettinad' and p.sub_type_id is not null`)).toEqual([{ n: 0 }]);
    expect(await codes(`select count(distinct sub_type_id)::int as n from pieces`)).toEqual([{ n: 10 }]);
  });
  it('EP-15-S2 AC3: seeds the inclusion types with a unit', async () => {
    expect(await codes('select name, unit, kundan_only from inclusion_types order by sort_order')).toEqual([
      ['Stones', false], ['Pearls', false], ['Beads', false], ['Lab stones', false], ['White stone / AD', false], ['Coral', false],
      ['Lab beads', false], ['Special green / red', false], ['Real emerald', true], ['Uncut', true], ['Real ruby', true], ['Kundan weight', true],
    ].map(([name, kundan_only]) => ({ name, unit: 'g', kundan_only })));
  });
  it('EP-15-S2 AC4: maps the manifest of BATCH-2026-044 and TAG-8841 to their entries', async () => {
    const rows = await codes(
      `select m.kind, c.name from parcel_manifest_rows m join parcels p on p.id = m.parcel_id
         left join categories c on c.id = m.category_id where p.code = 'BATCH-2026-044' order by m.position`,
    );
    expect(rows.map((r) => r.kind)).toEqual(['Nakas', 'Semi Nakas', 'E.F']);
    for (const r of rows) expect(r.name, r.kind).toBe(r.kind);
    expect(await codes(`select count(*)::int as n from parcel_manifest_rows where category_id is null`)).toEqual([{ n: 0 }]);
    const [piece] = await codes(
      `select s.name as style, u.label as purity, c.name as category from pieces p
         join styles s on s.id = p.style_id join purities u on u.id = p.purity_id join categories c on c.id = p.category_id
        where p.tag_no = 'TAG-8841'`,
    );
    expect(piece).toEqual({ style: 'Kundan', purity: '22K', category: 'Nakas' });
    expect(await codes(`select count(*)::int as n from pieces where style is not null and style <> '' and style_id is null`)).toEqual([{ n: 0 }]);
    expect(await codes(`select count(*)::int as n from order_copies where purity is not null and purity_id is null`)).toEqual([{ n: 0 }]);
    expect(await codes(`select count(*)::int as n from karigar_specialties where specialty_id is null`)).toEqual([{ n: 0 }]);
  });
  it('EP-15-S2 AC5: adds the style "Nakshi", which matches no prototype style, and names it in the seed output', async () => {
    expect((await names('styles'))[7]).toBe('Nakshi');
    const line = seedLog.find((l) => l.startsWith('Reference entries added from seed data:'));
    expect(line).toContain('styles Nakshi');
    expect(line).not.toContain('categories');
  });
  it('moves demo times so the demo now is the load time, stored in UTC (AC6)', async () => {
    const shift = NOW.getTime() - DEMO_BASE;
    const rows = await codes(
      `select tag_no, tagged_at, to_char(tagged_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as utc,
              tagged_at::text as text from pieces`,
    );
    const byTag = new Map(rows.map((r) => [r.tag_no, r]));
    for (const p of state.pieces) {
      const row = byTag.get(p.id);
      expect(row.tagged_at.getTime(), `${p.id} tagged_at`).toBe(p.taggedAt + shift);
      expect(row.utc, `${p.id} tagged_at in UTC`).toBe(new Date(p.taggedAt + shift).toISOString());
      expect(row.text).toMatch(/\+00$/);
    }
    const [latest] = await codes('select max(tagged_at) as at from pieces');
    expect(latest.at.getTime()).toBeLessThanOrEqual(NOW.getTime());
    expect(NOW.getTime() - latest.at.getTime()).toBeLessThan(366 * 24 * 3600 * 1000);
  });
  it('reads every piece weight back as its four-decimal source value', async () => {
    const rows = await codes('select tag_no, gross_units, stone_units from pieces');
    const byTag = new Map(rows.map((r) => [r.tag_no, r]));
    for (const p of state.pieces) {
      const row = byTag.get(p.id);
      expect(unitsToGrams(row.gross_units), `${p.id} gross`).toBe(display(p.grossG));
      expect(unitsToGrams(row.stone_units), `${p.id} stone`).toBe(display(p.stoneG));
      expect(Number(unitsToGrams(row.gross_units))).toBe(p.grossG);
    }
    expect(unitsToGrams(byTag.get('TAG-8701').gross_units)).toBe('30.5582');
    expect(unitsToGrams(byTag.get('TAG-8701').stone_units)).toBe('3.8469');
    expect(byTag.get('TAG-8841')).toMatchObject({ gross_units: 486500, stone_units: 70600 });
  });

  it('keeps every money socket empty and the prototype settings', async () => {
    const [money] = await codes(`select
      (select count(*) from pieces where value_inr is not null) as pieces,
      (select count(*) from customers where budget_inr is not null or spent_inr is not null) as customers,
      (select count(*) from stock_outs where amount_inr is not null) as stock_outs`);
    expect(money).toEqual({ pieces: 0, customers: 0, stock_outs: 0 });
    const [settings] = await codes('select pricing_enabled, lead_sla_hours, require_edit_token from settings');
    expect(settings).toEqual({ pricing_enabled: false, lead_sla_hours: 8, require_edit_token: true });
  });

  it('keeps the pool ledger equal to the balance', async () => {
    const [row] = await codes(
      'select p.balance_units, sum(e.delta_units)::bigint as ledger from metal_pools p join pool_entries e on e.metal_pool_id = p.id group by p.id',
    );
    expect(row.ledger).toBe(row.balance_units);
    expect(unitsToGrams(row.balance_units)).toBe(display(state.pool.balanceG));
  });

  it('keeps weighings, manifest rows and karigar gaps in prototype order', async () => {
    for (const pc of state.parcels) {
      const weighings = await pool.query(
        `select w.code, w.gross_units from parcel_weighings w join parcels p on p.id = w.parcel_id
          where p.code = $1 order by w.position`,
        [pc.id],
      );
      expect(weighings.rows.map((r) => [r.code, unitsToGrams(r.gross_units)])).toEqual(
        pc.weighings.map((w) => [w.id, display(w.grossG)]),
      );
      const manifest = await pool.query(
        `select m.code, m.kind, m.item_count from parcel_manifest_rows m join parcels p on p.id = m.parcel_id
          where p.code = $1 order by m.position`,
        [pc.id],
      );
      expect(manifest.rows).toEqual(pc.manifest.map((m) => ({ code: m.id, kind: m.kind, item_count: m.count })));
    }
    const karigars = await codes(
      `select k.code, k.email, k.phone, k.wastage_bp, k.status, k.language,
              (select array_agg(s.specialty order by s.position) from karigar_specialties s where s.karigar_id = k.id) as specialties
         from karigars k order by k.code`,
    );
    expect(karigars).toEqual([
      { code: 'KG-01', email: 'kg-01@example.com', phone: '+919840010101', wastage_bp: 70, status: 'active', language: 'Tamil', specialties: ['Chettinad'] },
      { code: 'KG-02', email: 'kg-02@example.com', phone: '+919840020202', wastage_bp: 80, status: 'active', language: 'Hindi', specialties: ['Kundan', 'Polki'] },
      { code: 'KG-04', email: 'kg-04@example.com', phone: '+919840040404', wastage_bp: 80, status: 'active', language: 'Hindi', specialties: ['Antique', 'Temple'] },
    ]);
  });
  it('gives every audit entry an actor that is a user of the shop', async () => {
    const rows = await codes(
      `select a.code, u.name as user_name, a.actor_name from audit_entries a
         left join users u on u.id = a.actor_id and u.shop_id = a.shop_id`,
    );
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.user_name).toBe(r.actor_name);
  });

  it('EP-28-S1 AC5: seeds 11 leads by state, takers as user ids, lost reasons and no hold column', async () => {
    const states = await codes('select state, count(*)::int as n from leads group by state order by state');
    expect(states).toEqual([
      { state: 'being_worked', n: 3 },
      { state: 'converted', n: 2 },
      { state: 'lost', n: 2 },
      { state: 'needs_glance', n: 3 },
      { state: 'opened', n: 1 },
    ]);
    const takers = await codes(
      `select l.code, u.name, l.taken_at = l.arrived_at as taken_at_arrival from leads l
         join users u on u.shop_id = l.shop_id and u.id = l.taken_by
        where l.code in ('LD-2026-210', 'LD-2026-211', 'LD-2026-213') order by l.code`,
    );
    expect(takers).toEqual([
      { code: 'LD-2026-210', name: 'Rajesh Verma', taken_at_arrival: true },
      { code: 'LD-2026-211', name: 'Deepak Rao', taken_at_arrival: true },
      { code: 'LD-2026-213', name: 'Deepak Rao', taken_at_arrival: null },
    ]);
    expect(await codes(`select code, lost_reason, note from leads where state = 'lost' order by code`)).toEqual([
      { code: 'LD-2026-203', lost_reason: 'Customer went elsewhere.', note: null },
      { code: 'LD-2026-204', lost_reason: 'Quote expired.', note: null },
    ]);
    expect(await codes('select distinct sla_limit_hours from leads')).toEqual([{ sla_limit_hours: 8 }]);
    const holdColumns = await codes(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'public' and table_name in ('leads', 'lead_items', 'pieces')
          and (column_name like '%hold%' or column_name like '%held%')`,
    );
    expect(holdColumns).toEqual([]);
  });
  it('EP-30-S1 AC4: the seeded stock and make routes land in the route columns with their time and user, and no hold', async () => {
    const rows = await codes(
      `select l.code as lead, i.route_kind, p.tag_no, j.code as job, u.name as routed_by, i.routed_at = l.arrived_at as at_arrival
         from lead_items i
         join leads l on l.id = i.lead_id
         left join pieces p on p.id = i.route_piece_id
         left join karigar_jobs j on j.id = i.route_job_id
         left join users u on u.shop_id = i.shop_id and u.id = i.routed_by
        where i.route_kind is not null order by l.code`,
    );
    expect(rows).toEqual([
      { lead: 'LD-2026-201', route_kind: 'make', tag_no: null, job: 'MO-2026-118', routed_by: 'Rajesh Verma', at_arrival: true },
      { lead: 'LD-2026-202', route_kind: 'stock', tag_no: 'TAG-8802', job: null, routed_by: 'Rajesh Verma', at_arrival: true },
    ]);
    expect(await codes('select count(*)::int as n from lead_items where route_kind is null and (routed_at is not null or routed_by is not null)')).toEqual([
      { n: 0 },
    ]);
    expect(await codes(`select status, version from pieces where tag_no = 'TAG-8802'`)).toEqual([{ status: 'in_stock', version: 1 }]);
  });
  it('stores HUIDs, holds and tokens the way the schema expects', async () => {
    const [row] = await codes(`select
      (select count(*) from pieces where huid = '') as empty_huids,
      (select count(*) from edit_tokens) as tokens`);
    expect(row).toEqual({ empty_huids: 0, tokens: 0 });
    const users = await codes('select role, status, email from users order by email');
    expect(users.every((u) => u.status === 'pending_activation')).toBe(true);
    expect(users.filter((u) => u.role === 'karigar')).toHaveLength(3);
  });

  it('EP-25-S1 AC5: ED-101 and ED-102 are seeded as proposals with their proposer and values', async () => {
    expect(
      await codes(`select e.code, e.field, e.before_units, e.after_units, e.before_count, e.after_count, e.status,
                          u.name as proposer, e.proposed_by_name
                     from piece_edits e left join users u on u.shop_id = e.shop_id and u.id = e.proposed_by_id
                    order by e.code`),
    ).toEqual([
      { code: 'ED-101', field: 'stoneCount', before_units: null, after_units: null, before_count: 4, after_count: 5, status: 'proposed', proposer: 'Deepak Rao', proposed_by_name: 'Deepak Rao' },
      { code: 'ED-102', field: 'grossG', before_units: 486500, after_units: 486100, before_count: null, after_count: null, status: 'proposed', proposer: 'Rajesh Verma', proposed_by_name: 'Rajesh Verma' },
    ]);
  });
  it('EP-22-S1 AC4: the held TAG-8802 is stored in stock with no link to the lead, every other piece keeps its state, and only a stopped piece keeps a prevStatus', async () => {
    const held = state.pieces.filter((p) => p.heldForLeadId);
    expect(held.map((p) => p.id)).toEqual(['TAG-8802']);
    const rows = await codes('select tag_no, status, prev_status from pieces');
    const byTag = new Map(rows.map((r) => [r.tag_no, r]));
    expect(byTag.size).toBe(state.pieces.length);
    for (const p of state.pieces) {
      expect(byTag.get(p.id), p.id).toEqual({
        tag_no: p.id,
        status: p.heldForLeadId ? 'in_stock' : p.status,
        prev_status: p.status === 'stopped' ? p.prevStatus : null,
      });
    }
    const pieceColumns = (await codes(`select column_name from information_schema.columns where table_name = 'pieces'`)).map(
      (r) => r.column_name,
    );
    expect(pieceColumns.filter((c) => /lead|held|hold/.test(c))).toEqual([]);
  });

  it('EP-24-S1 AC4: PR-101 is open on MO-2026-118 with no user ids, and the next problem code is PR-102', async () => {
    expect(
      await codes(
        `select p.code, p.target_kind, j.code as job_code, p.status, p.raised_by, p.cleared_by
           from problems p join karigar_jobs j on j.id = p.job_id order by p.code`,
      ),
    ).toEqual([{ code: 'PR-101', target_kind: 'job', job_code: 'MO-2026-118', status: 'open', raised_by: null, cleared_by: null }]);
    const client = await pool.connect();
    try {
      await client.query('begin');
      const { rows } = await client.query<{ id: string }>('select id from shops');
      const shop = await loadShopContext(client, rows[0].id);
      expect(await nextCode(client, shop, { table: 'problems', prefix: 'PR' })).toBe('PR-102');
    } finally {
      await client.query('rollback');
      client.release();
    }
  });
  it('refuses a second run and changes nothing (EP-09-S13 AC3: still 4 stored files; EP-14-S2 AC2: still 2 scales)', async () => {
    const scalesBefore = await codes('select code, version from scales order by code');
    await expect(seedPrototype(pool, { appEnv: 'development', storage })).rejects.toBeInstanceOf(SeedRefusedError);
    expect(await countRows(pool)).toEqual(counts);
    expect(await codes('select code, version from scales order by code')).toEqual(scalesBefore);
    expect(scalesBefore).toHaveLength(2);
    expect(storage.keys()).toHaveLength(12);
  });
  it('refuses to run in production (EP-09-S13 AC5: no object written)', async () => {
    const empty = new MemoryStorage();
    await expect(seedPrototype(pool, { appEnv: 'production', storage: empty })).rejects.toThrow(/APP_ENV=production/);
    expect(await countRows(pool)).toEqual(counts);
    expect(empty.keys()).toEqual([]);
  });
  it('EP-09-S13 AC1: stores the four bundled images with thumbnail and display copies under seed keys', async () => {
    const rows = await codes(
      `select code, original_name, content_type, storage_key, thumbnail_key, display_key, resize_failed,
              uploaded_by, uploaded_by_name, uploaded_at, retention_class
         from stored_files order by code`,
    );
    expect(rows.map((r) => [r.code, r.original_name])).toEqual([
      ['FILE-2030-00001', 'antique_kundan_choker_1793356203018.jpg'],
      ['FILE-2030-00002', 'chettinad_haram_necklace_1793356204785.jpg'],
      ['FILE-2030-00003', 'floral_polki_bangle_1793356203612.jpg'],
      ['FILE-2030-00004', 'peacock_ruby_pendant_1793356204370.jpg'],
    ]);
    for (const r of rows) {
      expect(r).toMatchObject({
        content_type: 'image/jpeg',
        storage_key: expect.stringMatching(/^seed\/[0-9a-f]{64}$/),
        resize_failed: false,
        uploaded_by: null,
        uploaded_by_name: 'Seed',
        uploaded_at: NOW,
        retention_class: 'standard',
      });
      expect(r.thumbnail_key).toBe(`${r.storage_key}-thumb.jpg`);
      expect(r.display_key).toBe(`${r.storage_key}-display.jpg`);
    }
    const keys = rows.flatMap((r) => [r.storage_key, r.thumbnail_key, r.display_key]).sort();
    expect(storage.keys()).toEqual(keys);
    expect(keys).toHaveLength(12);
  });
  it('EP-09-S13 AC2: attaches each piece photo, order copy reference and job reference the prototype used', async () => {
    const rows = await codes(
      `select a.owner_type, a.role, a.position, a.attached_by, a.attached_by_name, f.original_name,
              coalesce(p.tag_no, o.code, j.code) as owner
         from attachments a join stored_files f on f.id = a.file_id
         left join pieces p on p.id = a.piece_id
         left join order_copies o on o.id = a.order_copy_id
         left join karigar_jobs j on j.id = a.job_id
        order by a.owner_type, owner, a.position`,
    );
    const actual = (type: string) =>
      rows.filter((r) => r.owner_type === type).map((r) => [r.owner, r.role, r.position, r.original_name]);
    const expected = (role: string, list: Array<{ id: string; images: string[] }>) =>
      list
        .flatMap((x) => [...new Set(x.images)].map((name, i) => [x.id, role, i + 1, name]))
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || Number(a[2]) - Number(b[2]));
    expect(actual('piece')).toEqual(expected('photo', state.pieces.map((p) => ({ id: p.id, images: p.photos }))));
    expect(actual('order_copy')).toEqual(
      expected('reference', state.orderCopies.map((o) => ({ id: o.id, images: o.refImages }))),
    );
    expect(actual('job')).toEqual(
      expected('reference', state.jobs.map((j) => ({ id: j.id, images: j.refImage ? [j.refImage] : [] }))),
    );
    expect(actual('piece').length).toBeGreaterThan(0);
    expect(actual('order_copy').length).toBeGreaterThan(0);
    expect(actual('job').length).toBeGreaterThan(0);
    expect(rows.every((r) => r.attached_by === null && r.attached_by_name === 'Seed')).toBe(true);
  });
  it('EP-09-S13 AC3: seeding a fresh database with the same bucket still gives 4 files and 12 objects', async () => {
    const second = await createTempDatabase();
    const secondPool = createPool(second.url, 2);
    try {
      await migrate(secondPool, new URL('../../migrations/', import.meta.url));
      const again = await seedPrototype(secondPool, { appEnv: 'development', now: NOW, storage });
      expect(again.stored_files).toBe(4);
      expect(again.attachments).toBe(counts.attachments);
      expect(storage.keys()).toHaveLength(12);
    } finally {
      await secondPool.end();
      await second.drop();
    }
  }, 60_000);
  it('skips the seed images with a message when file storage is not configured', async () => {
    const third = await createTempDatabase();
    const thirdPool = createPool(third.url, 2);
    const lines: string[] = [];
    try {
      await migrate(thirdPool, new URL('../../migrations/', import.meta.url));
      const plain = await seedPrototype(thirdPool, { appEnv: 'development', now: NOW, log: (l) => lines.push(l) });
      expect(plain).toMatchObject({ stored_files: 0, attachments: 0, pieces: counts.pieces });
      expect(lines).toContain('File storage is not configured: seed images skipped.');
      expect(lines.filter((l) => !l.startsWith('Reference entries added from seed data:'))).toEqual([
        'File storage is not configured: seed images skipped.',
      ]);
    } finally {
      await thirdPool.end();
      await third.drop();
    }
  }, 60_000);
});
