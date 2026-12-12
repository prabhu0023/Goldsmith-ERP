/**
 * Read lead routing and list lead line matches (EP-30-S3 AC1-5, S6 counts, S8 AC4-5) through the
 * production app. The seeded half checks the Sharma lead LD-2026-208 against TAG-8841; the harness
 * half builds its own pieces and leads to pin the weight boundary, the status filter, `gone` and the
 * karigar refusal.
 */
import { shopDateTime } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addLeadRow, KARIGAR_REFUSED, type LeadsHarness, startLeadsHarness, startSeededApp, type SeededApp } from './lead-test-helpers.js';
const NOV_20 = new Date(shopDateTime('2026-11-20', 0, 0));
const SHARMA_ITEMS = [
  { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '80.0000' },
  { name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: '41.5900' },
];
describeDb('lead routing reads on the seed (EP-30-S3 AC1, S6, load budget)', () => {
  let app: SeededApp;
  beforeAll(async () => {
    app = await startSeededApp();
    await app.pool.query(`update leads set needed_by = $2 where shop_id = $1 and code = 'LD-2026-208'`, [app.shop.shopId, NOV_20]);
    const lead = (await app.call('readLead', { leadId: 'LD-2026-208' }, app.sessions.rajesh)).body.lead as { version: number };
    const kept = await app.call(
      'confirmLead',
      { leadId: 'LD-2026-208', version: lead.version, customerName: 'Ramesh Sharma', phone: '+91 98401 55504', neededBy: '2026-11-20', items: SHARMA_ITEMS },
      app.sessions.rajesh,
    );
    expect(kept.status).toBe(200);
  }, 60_000);
  afterAll(async () => {
    await app?.close();
  });
  it('S3 AC1, S6 AC1: the lead reads with two unrouted lines, a shop date and the counts, within 2 s', async () => {
    const started = Date.now();
    const res = await app.call('readLeadRouting', { leadId: 'LD-2026-208' }, app.sessions.rajesh);
    const matches = await app.call('listLeadLineMatches', { leadId: 'LD-2026-208', lineNo: 1 }, app.sessions.rajesh);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(res.status).toBe(200);
    expect(res.body.lead).toMatchObject({
      leadId: 'LD-2026-208',
      customerName: 'Ramesh Sharma',
      neededBy: '2026-11-20',
      state: 'opened',
      lineCount: 2,
      routedCount: 0,
    });
    const lines = (res.body.lead as { lines: unknown[] }).lines;
    expect(lines).toEqual([
      { lineNo: 0, name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '80.0000', route: null },
      { lineNo: 1, name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: '41.5900', route: null },
    ]);
    // A line matches a piece by its kind, and the seeded kinds are the owner's five categories now
    // (TAG-8841 is a Nakas), so the line "Kundan Choker" finds nothing until a decision is taken on it.
    const items = matches.body.items as Array<{ tagNo: string; grossG: string }>;
    expect(items).toEqual([]);
  });
  it('S3 AC2: no in-stock Temple Haram on the seed gives an empty list', async () => {
    const res = await app.call('listLeadLineMatches', { leadId: 'LD-2026-208', lineNo: 0 }, app.sessions.rajesh);
    expect(res.body).toEqual({ ok: true, items: [], nextCursor: null, pageSize: 50 });
  });
  it('S6 AC1, AC2: the seeded converted leads read their routes and counts', async () => {
    const make = (await app.call('readLeadRouting', { leadId: 'LD-2026-201' }, app.sessions.rajesh)).body.lead as {
      state: string;
      lineCount: number;
      routedCount: number;
      lines: Array<{ route: { kind: string; routedByName: string; job: { jobId: string } } | null }>;
    };
    expect(make).toMatchObject({ state: 'converted', lineCount: 1, routedCount: 1 });
    expect(make.lines[0].route).toMatchObject({ kind: 'make', routedByName: 'Rajesh Verma', job: { jobId: 'MO-2026-118' } });
    const stock = (await app.call('readLeadRouting', { leadId: 'LD-2026-202' }, app.sessions.rajesh)).body.lead as {
      lines: Array<{ route: { kind: string; piece: { tagNo: string; gone: string | null } } | null }>;
    };
    expect(stock.lines[0].route).toMatchObject({ kind: 'stock', piece: { tagNo: 'TAG-8802', gone: null } });
  });
});
describeDb('lead routing reads (EP-30-S3 AC2-5, S6, S8 AC4-5)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const addPieceOf = async (
    tagNo: string,
    over: { kind?: string | null; gross?: number; stone?: number; status?: string } = {},
  ): Promise<string> => {
    const status = over.status ?? 'in_stock';
    const { rows } = await h.pool.query<{ id: string }>(
      `insert into pieces (shop_id, location_id, tag_no, name, kind, purity, gross_units, stone_units, status, prev_status)
       values ($1, $2, $3, $3, $4, '22K', $5, $6, $7, case when $7 = 'stopped' then 'in_stock' end) returning id`,
      [h.shop.shopId, h.shop.locationId, tagNo, over.kind === undefined ? 'Polki Choker' : over.kind, over.gross ?? 600000, over.stone ?? 0, status],
    );
    return rows[0].id;
  };
  const addLead = async (code: string, lines: Array<{ name: string; qty?: number; weight?: number | null }>, state = 'opened'): Promise<string> => {
    const id = await addLeadRow(h, { code, state, title: `Lead ${code}` });
    for (const [position, line] of lines.entries()) {
      await h.pool.query(
        `insert into lead_items (shop_id, lead_id, position, name, qty, approx_weight_units) values ($1, $2, $3, $4, $5, $6)`,
        [h.shop.shopId, id, position, line.name, line.qty ?? 1, line.weight === undefined ? 455000 : line.weight],
      );
    }
    return id;
  };
  const matchTags = async (code: string, lineNo: number, extra: Record<string, unknown> = {}): Promise<string[]> => {
    const res = await h.asStaff('listLeadLineMatches', { leadId: code, lineNo, ...extra });
    expect(res.status).toBe(200);
    return (res.body.items as Array<{ tagNo: string }>).map((i) => i.tagNo);
  };
  it('S3 AC3: pure gold 36.4000 and 54.6000 g are listed and 54.6001 g is not, for a 45.5000 g Polki Choker line', async () => {
    await addLead('LD-2026-901', [{ name: 'Polki Choker' }]);
    // Gross is far outside the window in all three, so the pure gold weight decides.
    await addPieceOf('TAG-9011', { gross: 700000, stone: 700000 - 364000 });
    await addPieceOf('TAG-9012', { gross: 700000, stone: 700000 - 546000 });
    await addPieceOf('TAG-9013', { gross: 700000, stone: 700000 - 546001 });
    expect(await matchTags('LD-2026-901', 0)).toEqual(['TAG-9011', 'TAG-9012']);
    const res = await h.asStaff('listLeadLineMatches', { leadId: 'LD-2026-901', lineNo: 0 });
    expect((res.body.items as unknown[])[0]).toEqual({
      tagNo: 'TAG-9011',
      name: 'TAG-9011',
      kind: 'Polki Choker',
      purity: '22K',
      grossG: '70.0000',
      pureGoldG: '36.4000',
    });
  });
  it('S3 AC3: the gross weight also matches, and the 20% window stays on integers', async () => {
    await addLead('LD-2026-902', [{ name: 'Jhumka Pair' }]);
    await addPieceOf('TAG-9021', { kind: 'Jhumka Pair', gross: 546000, stone: 200000 });
    await addPieceOf('TAG-9022', { kind: 'Jhumka Pair', gross: 546001, stone: 200000 });
    expect(await matchTags('LD-2026-902', 0)).toEqual(['TAG-9021']);
  });
  it('S3 AC4: billed, scrapped, stopped, draft and with_owner pieces are not listed; a piece linked to another lead is', async () => {
    const other = await addLead('LD-2026-903', [{ name: 'Antique Choker', weight: null }]);
    await addLead('LD-2026-904', [{ name: 'Antique Choker', weight: null }]);
    const linked = await addPieceOf('TAG-9031', { kind: 'Antique Choker' });
    for (const [tag, status] of [
      ['TAG-9032', 'billed'],
      ['TAG-9033', 'scrapped'],
      ['TAG-9034', 'stopped'],
      ['TAG-9035', 'draft'],
      ['TAG-9036', 'with_owner'],
    ] as const) {
      await addPieceOf(tag, { kind: 'Antique Choker', status });
    }
    await h.pool.query(
      `update lead_items set route_kind = 'stock', route_piece_id = $2, routed_at = now(), routed_by = $3
        where shop_id = $1 and lead_id = $4 and position = 0`,
      [h.shop.shopId, linked, h.userId, other],
    );
    expect(await matchTags('LD-2026-904', 0)).toEqual(['TAG-9031']);
  });
  it('S3: a line with no weight matches on kind alone, a piece with no kind matches nothing, an unrelated kind is left out', async () => {
    await addLead('LD-2026-905', [{ name: 'Temple Haram', weight: null }]);
    await addPieceOf('TAG-9051', { kind: 'Temple Haram', gross: 5000000 });
    await addPieceOf('TAG-9052', { kind: null });
    await addPieceOf('TAG-9053', { kind: 'Floral Bangle' });
    expect(await matchTags('LD-2026-905', 0)).toEqual(['TAG-9051']);
  });
  it('S3: matches come nearest in weight first, then by tag, and page by a cursor', async () => {
    await addLead('LD-2026-906', [{ name: 'Rani Haar', weight: 500000 }]);
    await addPieceOf('TAG-9063', { kind: 'Rani Haar', gross: 500000 });
    await addPieceOf('TAG-9062', { kind: 'Rani Haar', gross: 500000 });
    await addPieceOf('TAG-9061', { kind: 'Rani Haar', gross: 520000 });
    expect(await matchTags('LD-2026-906', 0)).toEqual(['TAG-9062', 'TAG-9063', 'TAG-9061']);
    const first = await h.asStaff('listLeadLineMatches', { leadId: 'LD-2026-906', lineNo: 0, pageSize: 2 });
    expect((first.body.items as Array<{ tagNo: string }>).map((i) => i.tagNo)).toEqual(['TAG-9062', 'TAG-9063']);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    expect(await matchTags('LD-2026-906', 0, { pageSize: 2, cursor: first.body.nextCursor })).toEqual(['TAG-9061']);
    const bad = await h.asStaff('listLeadLineMatches', { leadId: 'LD-2026-906', lineNo: 0, cursor: 'not-a-cursor' });
    expect(bad.status).toBe(400);
  });
  it('S3, S6: an unknown lead or line is not_found; a closed lead still reads', async () => {
    await addLead('LD-2026-907', [{ name: 'Ring' }], 'lost');
    expect(await h.asStaff('readLeadRouting', { leadId: 'LD-2026-999' })).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Lead LD-2026-999 was not found.' },
    });
    expect((await h.asStaff('listLeadLineMatches', { leadId: 'LD-2026-907', lineNo: 4 })).status).toBe(404);
    const read = await h.asStaff('readLeadRouting', { leadId: 'LD-2026-907' });
    expect(read.body.lead).toMatchObject({ state: 'lost', lineCount: 1, routedCount: 0 });
  });
  it('S6 AC5: routed counts follow the lines with a route, and a line with a make job names its karigar and job', async () => {
    const id = await addLead('LD-2026-908', [{ name: 'Haram' }, { name: 'Choker' }, { name: 'Ring' }], 'being_worked');
    const piece = await addPieceOf('TAG-9081', { kind: 'Choker' });
    await h.pool.query(
      `update lead_items set route_kind = 'stock', route_piece_id = $2, routed_at = now(), routed_by = $3 where lead_id = $1 and position = 1`,
      [id, piece, h.userId],
    );
    const karigar = (
      await h.pool.query<{ id: string }>(
        `insert into karigars (shop_id, code, name, email, wastage_bp) values ($1, 'KG-91', 'Mohan Das', 'kg91@example.test', 70) returning id`,
        [h.shop.shopId],
      )
    ).rows[0].id;
    const job = (
      await h.pool.query<{ id: string }>(
        `insert into karigar_jobs (shop_id, code, karigar_id, status, target_gross_units, target_net_units, tolerance_units, gold_issued_units)
         values ($1, 'MO-2026-908', $2, 'sent', 845000, 784000, 5000, 800000) returning id`,
        [h.shop.shopId, karigar],
      )
    ).rows[0].id;
    await h.pool.query(
      `update lead_items set route_kind = 'make', route_job_id = $2, routed_at = now(), routed_by = $3 where lead_id = $1 and position = 2`,
      [id, job, h.userId],
    );
    const lead = (await h.asStaff('readLeadRouting', { leadId: 'LD-2026-908' })).body.lead as {
      lineCount: number;
      routedCount: number;
      lines: Array<{ lineNo: number; route: Record<string, unknown> | null }>;
    };
    expect(lead).toMatchObject({ lineCount: 3, routedCount: 2 });
    expect(lead.lines.map((l) => l.route?.kind ?? null)).toEqual([null, 'stock', 'make']);
    expect(lead.lines[2].route).toMatchObject({ kind: 'make', job: { jobId: 'MO-2026-908', status: 'sent', karigarName: 'Mohan Das' } });
  });
  it('S8 AC4, AC5: a linked piece reads gone sold after it is billed, scrapped when scrapped, and not gone when stopped', async () => {
    const id = await addLead('LD-2026-909', [{ name: 'A' }, { name: 'B' }, { name: 'C' }], 'converted');
    const pieces = [await addPieceOf('TAG-9091', { kind: 'A' }), await addPieceOf('TAG-9092', { kind: 'B' }), await addPieceOf('TAG-9093', { kind: 'C' })];
    for (const [position, piece] of pieces.entries()) {
      await h.pool.query(
        `update lead_items set route_kind = 'stock', route_piece_id = $2, routed_at = now(), routed_by = $3 where lead_id = $1 and position = $4`,
        [id, piece, h.userId, position],
      );
    }
    await h.pool.query(`update pieces set status = 'billed' where id = $1`, [pieces[0]]);
    await h.pool.query(`update pieces set status = 'scrapped' where id = $1`, [pieces[1]]);
    await h.pool.query(`update pieces set status = 'stopped', prev_status = 'in_stock' where id = $1`, [pieces[2]]);
    const lead = (await h.asStaff('readLeadRouting', { leadId: 'LD-2026-909' })).body.lead as {
      state: string;
      routedCount: number;
      lines: Array<{ route: { piece: { tagNo: string; status: string; gone: string | null } } }>;
    };
    expect(lead.lines.map((l) => [l.route.piece.tagNo, l.route.piece.status, l.route.piece.gone])).toEqual([
      ['TAG-9091', 'billed', 'sold'],
      ['TAG-9092', 'scrapped', 'scrapped'],
      ['TAG-9093', 'stopped', null],
    ]);
    // The line keeps its route and the lead stays converted (S2 rule, S8 server rule).
    expect(lead).toMatchObject({ state: 'converted', routedCount: 3 });
  });
  it('S3 AC5: a karigar is forbidden on both reads and gets no lead or piece data', async () => {
    await addLead('LD-2026-910', [{ name: 'Ring' }]);
    for (const [op, body] of [
      ['readLeadRouting', { leadId: 'LD-2026-910' }],
      ['listLeadLineMatches', { leadId: 'LD-2026-910', lineNo: 0 }],
    ] as const) {
      expect(await h.call(op, body, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
    }
  });
});
