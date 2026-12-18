/**
 * The lead inbox (EP-28-S6, S7), Read Lead, the late-leads summary (S9 AC5) and a counter lead on
 * the seed (S2 AC1, S5 AC1, S13 AC1 counts), on a temp database seeded at SERVER_NOW, plus paging
 * and the empty tab on a shop of their own.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addLeadRow, KARIGAR_REFUSED, type LeadsHarness, type SeededApp, startLeadsHarness, startSeededApp } from './lead-test-helpers.js';
type Row = Record<string, unknown> & { leadId: string };
describeDb('the lead inbox on the seed (EP-28-S6, S7, S9 AC5)', () => {
  let app: SeededApp;
  beforeAll(async () => {
    app = await startSeededApp();
  }, 60_000);
  afterAll(async () => {
    await app?.close();
  });
  const list = async (tab: string, session = app.sessions.rajesh) => {
    const res = await app.call('listLeads', { tab }, session);
    expect(res.status).toBe(200);
    return res.body as { items: Row[]; counts: Record<string, number>; nextCursor: string | null };
  };
  const codes = (rows: Row[]) => rows.map((r) => r.leadId);
  it('S6 AC1: oldest first, with source, age and the SLA label from the server', async () => {
    const { items } = await list('glance');
    expect(items.slice(0, 3).map((r) => [r.leadId, r.source, r.ageLabel, (r.sla as { label: string }).label])).toEqual([
      ['LD-2026-207', 'whatsapp', 'arrived 11 h ago', '8 h limit passed · owner told'],
      ['LD-2026-208', 'whatsapp', 'arrived 9 h ago', '8 h limit passed · owner told'],
      ['LD-2026-209', 'email', 'arrived 2 h ago', 'within time · 6 h left'],
    ]);
    expect(items[2].sla).toMatchObject({ phase: 'running', leftH: 6 });
    expect(items[0].sla).toMatchObject({ phase: 'late', leftH: 0 });
  });
  it('S6 AC2: LD-2026-210, a counter lead Rajesh works, reads "taken 40 min ago by Rajesh" and "being worked"', async () => {
    const row = (await list('worked')).items.find((r) => r.leadId === 'LD-2026-210');
    expect(row).toMatchObject({
      source: 'counter',
      state: 'being_worked',
      takenByName: 'Rajesh Verma',
      ageLabel: 'taken 40 min ago by Rajesh',
      sla: { phase: 'met', label: 'being worked' },
    });
  });
  it('S6 AC3: ages and labels are computed from the server clock, with the due time in UTC', async () => {
    const row = (await list('glance')).items.find((r) => r.leadId === 'LD-2026-209');
    // Arrived 2 h before SERVER_NOW; due 8 h after arrival.
    expect(row?.arrivedAt).toBe(new Date(SERVER_NOW.getTime() - 2 * 3600_000).toISOString());
    expect(row?.sla).toMatchObject({ dueAt: new Date(SERVER_NOW.getTime() + 6 * 3600_000).toISOString() });
  });
  it('S6 AC5: Vijay Kumar (Karigar) is refused with forbidden on List Leads, Read Lead and the late-leads summary', async () => {
    expect(await app.call('listLeads', { tab: 'all' }, app.sessions.vijay)).toEqual(KARIGAR_REFUSED);
    expect(await app.call('readLead', { leadId: 'LD-2026-207' }, app.sessions.vijay)).toEqual(KARIGAR_REFUSED);
    expect(await app.call('readLateLeads', {}, app.sessions.vijay)).toEqual(KARIGAR_REFUSED);
  });
  it('S7 AC1: the tabs read 3, 4 and 11 from the same read', async () => {
    for (const tab of ['glance', 'worked', 'all']) {
      expect((await list(tab)).counts).toEqual({ glance: 3, worked: 4, all: 11 });
    }
  });
  it('S7 AC2: "Needs a glance" holds only LD-2026-207, 208 and 209, oldest first', async () => {
    const { items } = await list('glance');
    expect(codes(items)).toEqual(['LD-2026-207', 'LD-2026-208', 'LD-2026-209']);
    expect(items.every((r) => r.state === 'needs_glance')).toBe(true);
  });
  it('order: newest returns the glance tab newest first; no order is still oldest first', async () => {
    const newest = await app.call('listLeads', { tab: 'glance', order: 'newest' }, app.sessions.rajesh);
    expect(codes((newest.body as { items: Row[] }).items)).toEqual(['LD-2026-209', 'LD-2026-208', 'LD-2026-207']);
    expect(codes((await list('glance')).items)).toEqual(['LD-2026-207', 'LD-2026-208', 'LD-2026-209']);
  });
  it('S7 AC3: "Being worked" holds the opened and being_worked leads LD-2026-210 to 213, oldest first', async () => {
    const { items } = await list('worked');
    expect([...codes(items)].sort()).toEqual(['LD-2026-210', 'LD-2026-211', 'LD-2026-212', 'LD-2026-213']);
    const arrived = items.map((r) => Date.parse(r.arrivedAt as string));
    expect(arrived).toEqual([...arrived].sort((a, b) => a - b));
    expect(new Set(items.map((r) => r.state))).toEqual(new Set(['opened', 'being_worked']));
  });
  it('S7 AC4: "All" holds every lead, converted and lost ones too', async () => {
    const { items } = await list('all');
    expect(items).toHaveLength(11);
    expect(codes(items)).toEqual(expect.arrayContaining(['LD-2026-201', 'LD-2026-202', 'LD-2026-203', 'LD-2026-204']));
    expect(items.find((r) => r.leadId === 'LD-2026-203')?.sla).toMatchObject({ phase: 'met', label: 'closed' });
  });
  it('S7 rule: any other tab is a validation error', async () => {
    const res = await app.call('listLeads', { tab: 'late' }, app.sessions.rajesh);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', field: 'tab' });
  });
  it('Read Lead: one lead with its lines and lost reason; an unknown code is not_found', async () => {
    const lost = await app.call('readLead', { leadId: 'LD-2026-203' }, app.sessions.deepak);
    expect(lost.status).toBe(200);
    expect(lost.body.lead).toMatchObject({
      leadId: 'LD-2026-203',
      state: 'lost',
      lostReason: 'Customer went elsewhere.',
      items: [{ name: 'Navratna ring', style: 'Jadau', qty: 1, approxWeightG: '10.0000' }],
    });
    expect(await app.call('readLead', { leadId: 'LD-2026-999' }, app.sessions.rajesh)).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Lead LD-2026-999 was not found.' },
    });
  });
  it('S9 AC5: two late leads give one summary sentence with each lead and its hours, oldest first', async () => {
    const res = await app.call('readLateLeads', {}, app.sessions.sanjay);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      count: 2,
      sentence: '2 leads nobody has opened for over 8 hours',
      items: [
        { leadId: 'LD-2026-207', title: expect.any(String), hoursWaiting: 11 },
        { leadId: 'LD-2026-208', title: expect.stringContaining('Sharma wedding'), hoursWaiting: 9 },
      ],
    });
  });
  it('S2 AC1, S5 AC1, S13 AC1: Mrs Nair at the counter becomes LD-2026-214 linked to CU-005, and the counts go up by 1', async () => {
    const before = (await list('all', app.sessions.deepak)).counts;
    const res = await app.call(
      'createLead',
      { customerName: 'Mrs Nair', phone: '98401 55505', items: [{ name: 'Polki Choker', qty: 1 }] },
      app.sessions.rajesh,
    );
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'LD-2026-214' } });
    const read = await app.call('readLead', { leadId: 'LD-2026-214' }, app.sessions.deepak);
    expect(read.body.lead).toMatchObject({
      title: 'Mrs Nair · 1 × Polki Choker',
      source: 'counter',
      state: 'opened',
      customerId: 'CU-005',
      arrivedAt: SERVER_NOW.toISOString(),
      takenByName: 'Rajesh Verma',
      sla: { phase: 'running', label: 'within time · 8 h left' },
    });
    const after = await list('worked', app.sessions.deepak);
    expect(after.counts).toEqual({ glance: before.glance, worked: before.worked + 1, all: before.all + 1 });
    expect(codes(after.items)).toContain('LD-2026-214');
    expect(codes((await list('all', app.sessions.deepak)).items)).toContain('LD-2026-214');
    expect(app.logged).toEqual([]);
  });
});
describeDb('inbox paging and an empty tab (EP-28-S6 AC4, S7 AC5)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S7 AC5: an empty "Needs a glance" tab answers no rows (the web shows its sentence)', async () => {
    const res = await h.asStaff('listLeads', { tab: 'glance' });
    expect(res).toEqual({
      status: 200,
      body: { ok: true, items: [], nextCursor: null, pageSize: 50, counts: { glance: 0, worked: 0, all: 0 } },
    });
    expect(await h.asOwner('readLateLeads', {})).toEqual({ status: 200, body: { ok: true, count: 0, sentence: null, items: [] } });
  });
  it('S9 AC5: one late lead reads "1 lead nobody has opened for over 8 hours"', async () => {
    await addLeadRow(h, { code: 'LD-2026-951', state: 'needs_glance', arrivedAt: new Date(SERVER_NOW.getTime() - 9 * 3600_000) });
    const res = await h.asOwner('readLateLeads', {});
    expect(res.body).toMatchObject({ count: 1, sentence: '1 lead nobody has opened for over 8 hours' });
    await h.pool.query(`delete from leads where shop_id = $1`, [h.shop.shopId]);
  });
  it('S6 AC4: 200 leads are paged by cursor, oldest first, the first page in under 2 seconds', async () => {
    await h.pool.query(
      `insert into leads (shop_id, code, title, source, state, arrived_at)
       select $1, 'LD-2026-' || lpad(i::text, 4, '0'), 'Lead ' || i, 'whatsapp',
              (array['needs_glance', 'opened', 'being_worked', 'converted'])[1 + i % 4],
              -- Two leads per minute, so the id breaks the ties.
              $2::timestamptz - make_interval(mins => 1000 - i / 2)
         from generate_series(1, 200) i`,
      [h.shop.shopId, SERVER_NOW],
    );
    const started = Date.now();
    const first = await h.asStaff('listLeads', { tab: 'all', pageSize: 50 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(first.body.counts).toEqual({ glance: 50, worked: 100, all: 200 });
    const seen: Row[] = [...(first.body.items as Row[])];
    let cursor = first.body.nextCursor as string | null;
    while (cursor !== null) {
      const page = await h.asStaff('listLeads', { tab: 'all', pageSize: 50, cursor });
      expect(page.status).toBe(200);
      seen.push(...(page.body.items as Row[]));
      cursor = page.body.nextCursor as string | null;
    }
    expect(seen).toHaveLength(200);
    expect(new Set(seen.map((r) => r.leadId)).size).toBe(200);
    const arrived = seen.map((r) => Date.parse(r.arrivedAt as string));
    expect(arrived).toEqual([...arrived].sort((a, b) => a - b));
    const bad = await h.asStaff('listLeads', { tab: 'all', cursor: 'not-a-cursor' });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ code: 'validation', field: 'cursor' });
  });
  it('order: newest pages all 200 leads once, arrival time descending', async () => {
    const seen: Row[] = [];
    let cursor: string | null = null;
    do {
      const page = await h.asStaff('listLeads', { tab: 'all', order: 'newest', pageSize: 50, ...(cursor ? { cursor } : {}) });
      expect(page.status).toBe(200);
      seen.push(...(page.body.items as Row[]));
      cursor = page.body.nextCursor as string | null;
    } while (cursor !== null);
    expect(seen).toHaveLength(200);
    expect(new Set(seen.map((r) => r.leadId)).size).toBe(200);
    const arrived = seen.map((r) => Date.parse(r.arrivedAt as string));
    expect(arrived).toEqual([...arrived].sort((a, b) => b - a));
  });
  describe('another shop', () => {
    it("lists and reads only the caller's shop: another shop's lead is not_found", async () => {
      const other = await startLeadsHarness();
      try {
        await addLeadRow(other, { code: 'LD-2026-990' });
        expect((await h.asStaff('readLead', { leadId: 'LD-2026-990' })).status).toBe(404);
        const all = await h.asStaff('listLeads', { tab: 'all', pageSize: 200 });
        expect((all.body.items as Row[]).map((r) => r.leadId)).not.toContain('LD-2026-990');
      } finally {
        await other.close();
      }
    });
  });
});
describeDb('the inbox filtered by a broadcast (EP-34-S9 AC5)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  it('16 replies to BC-2026-0007 are listed by the filter, among other leads; an unknown code lists none', async () => {
    const { rows } = await h.pool.query<{ id: string }>(
      `insert into broadcasts (shop_id, code, audience, message) values ($1, 'BC-2026-0007', 'VIP Bridal', 'Hello') returning id`,
      [h.shop.shopId],
    );
    await h.pool.query(
      `insert into leads (shop_id, code, title, source, state, arrived_at, broadcast_id)
       select $1, 'LD-2026-' || lpad(i::text, 4, '0'), 'Lead ' || i, 'whatsapp', 'needs_glance',
              $2::timestamptz - make_interval(mins => 100 - i), case when i <= 16 then $3::uuid end
         from generate_series(1, 21) i`,
      [h.shop.shopId, SERVER_NOW, rows[0].id],
    );
    const filtered = await h.asStaff('listLeads', { tab: 'glance', broadcastId: 'BC-2026-0007' });
    expect(filtered.status).toBe(200);
    expect((filtered.body.items as Row[]).map((r) => r.leadId)).toEqual(Array.from({ length: 16 }, (_, i) => `LD-2026-${String(i + 1).padStart(4, '0')}`));
    // The tab counts are the inbox's, not the filter's.
    expect(filtered.body.counts).toEqual({ glance: 21, worked: 0, all: 21 });
    expect(((await h.asStaff('listLeads', { tab: 'glance' })).body.items as Row[]).length).toBe(21);
    expect(((await h.asStaff('listLeads', { tab: 'glance', broadcastId: 'BC-2026-0099' })).body.items as Row[])).toEqual([]);
  });
});
