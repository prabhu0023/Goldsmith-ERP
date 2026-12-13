/**
 * EP-30-S5 (server), S2 and S9 on the make path: createOrderCopyAndJob with `leadId` and `lineNo`
 * routes that lead line to the new job in the same transaction. The last unrouted line makes the
 * lead converted; a line routed meanwhile, a lead that needs a glance or is lost, and a half
 * request are refused with nothing stored; the lead lock comes before the pool lock; the karigar
 * reads no lead data.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addKindPiece, addLineLead, lineAudit, lineState, refusedWith, routeLineToPiece } from '../leads/lead-routing-helpers.js';
import { leadAlerts, leadRow } from '../leads/lead-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import { jobAudits, type JobShop, newJobShop, sendCounts, sendInput } from './job-api-helpers.js';
describeDb('EP-30-S5 a lead line sent to a karigar as an order copy', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 16 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const ctx = (s: JobShop) => ({ pool: h.pool, shop: s.shop, userId: s.staffId });
  const send = (s: JobShop, leadId: string | undefined, lineNo: number | undefined, over: Record<string, unknown> = {}) =>
    h.call(
      'createOrderCopyAndJob',
      sendInput(s, { ...(leadId === undefined ? {} : { leadId }), ...(lineNo === undefined ? {} : { lineNo }), ...over }),
      { session: s.staff },
    );
  const noneStored = async (s: JobShop) => expect(await sendCounts(h, s)).toEqual({ orderCopies: 0, jobs: 0, entries: 1 });
  it('S5 AC2: the order copy stores the lead and the line, the line is make with the new job, the last line makes the lead converted', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-501', [{ name: 'Kundan Choker' }, { name: 'Bangle' }], 'being_worked', s.staffId);
    expect((await send(s, 'LD-2026-501', 0)).status).toBe(200);
    const res = await send(s, 'LD-2026-501', 1);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'MO-2026-002' } });
    const copy = (
      await h.pool.query(
        `select oc.lead_id is not null as has_lead, i.position, i.id = oc.lead_item_id as same_line
           from order_copies oc join lead_items i on i.id = oc.lead_item_id where oc.shop_id = $1 and i.position = 1`,
        [s.shop.shopId],
      )
    ).rows;
    expect(copy).toEqual([{ has_lead: true, position: 1, same_line: true }]);
    const line = await lineState(ctx(s), 'LD-2026-501', 1);
    const job = (await h.pool.query('select id from karigar_jobs where shop_id = $1 and code = $2', [s.shop.shopId, 'MO-2026-002'])).rows[0];
    expect(line).toMatchObject({ route_kind: 'make', route_piece_id: null, route_job_id: job.id, routed_by: s.staffId });
    expect(line.routed_at).toEqual(new Date('2026-11-21T10:00:00.000Z'));
    expect((await leadRow(ctx(s), 'LD-2026-501'))?.state).toBe('converted');
  });
  it('S2 AC2: a send for one of two unrouted lines of an opened lead makes it being_worked, with one lead alert', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-502', [{ name: 'Ring' }, { name: 'Bangle' }]);
    expect((await send(s, 'LD-2026-502', 0)).status).toBe(200);
    const lead = await leadRow(ctx(s), 'LD-2026-502');
    expect(lead?.state).toBe('being_worked');
    expect(lead?.taken_by).toBe(s.staffId);
    expect((await leadAlerts(ctx(s), 'LD-2026-502')).map((a) => (a.payload as { state: string }).state)).toEqual(['being_worked']);
  });
  it('S9 AC2: order_copy_job_created and line_routed_make both exist; the job entry names the lead, the line entry the line and the job', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-503', [{ name: 'Choker' }]);
    await send(s, 'LD-2026-503', 0);
    const job = await jobAudits(h, s);
    expect(job.map((a) => a.kind)).toEqual(['order_copy_job_created']);
    expect(job[0].after_value).toMatchObject({ leadId: 'LD-2026-503' });
    const lines = await lineAudit(ctx(s), 'LD-2026-503');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      kind: 'line_routed_make',
      entity_type: 'lead',
      entity_id: 'LD-2026-503',
      reference: 'MO-2026-001',
      actor_name: 'Rajesh Verma',
      before_value: { state: 'opened', jobId: null },
      after_value: { state: 'converted', jobId: 'MO-2026-001' },
    });
    expect(JSON.parse(lines[0].detail as string)).toEqual({ lineNo: 0 });
  });
  it('S5 AC4: a line routed meanwhile is refused "That line has already been routed." and nothing is stored', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-504', [{ name: 'Choker' }, { name: 'Ring' }], 'being_worked', s.staffId);
    await routeLineToPiece(ctx(s), 'LD-2026-504', 0, await addKindPiece(ctx(s), 'TAG-5040'));
    const before = await lineState(ctx(s), 'LD-2026-504', 0);
    expect(await send(s, 'LD-2026-504', 0)).toEqual(refusedWith('That line has already been routed.'));
    await noneStored(s);
    expect(await lineState(ctx(s), 'LD-2026-504', 0)).toEqual(before);
    expect((await leadRow(ctx(s), 'LD-2026-504'))?.state).toBe('being_worked');
  });
  it('a lead with a stock link and no make line refuses a send: sold from stock or made, not both', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-506', [{ name: 'Choker' }, { name: 'Ring' }], 'being_worked', s.staffId);
    await routeLineToPiece(ctx(s), 'LD-2026-506', 0, await addKindPiece(ctx(s), 'TAG-5060'));
    expect(await send(s, 'LD-2026-506', 1)).toEqual(refusedWith('This lead is already being sold from stock. Start a new lead to make it.'));
    await noneStored(s);
    expect((await lineState(ctx(s), 'LD-2026-506', 1)).route_kind).toBeNull();
  });
  it('S5 AC4: a link and a send racing for one line: one wins, the loser leaves no order copy, job or pool entry', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-505', [{ name: 'Kundan Choker' }]);
    await addKindPiece(ctx(s), 'TAG-5050');
    const results = await releaseTogether([
      () => send(s, 'LD-2026-505', 0),
      () => h.call('linkLeadLineToStock', { leadId: 'LD-2026-505', lineNo: 0, tagNo: 'TAG-5050' }, { session: s.staff }),
    ]);
    const { winner, losers } = expectExactlyOne(results);
    expect(losers).toEqual([refusedWith('That line has already been routed.')]);
    const made = winner === results[0];
    expect(await sendCounts(h, s)).toEqual(made ? { orderCopies: 1, jobs: 1, entries: 2 } : { orderCopies: 0, jobs: 0, entries: 1 });
    expect((await lineState(ctx(s), 'LD-2026-505', 0)).route_kind).toBe(made ? 'make' : 'stock');
    expect(await lineAudit(ctx(s), 'LD-2026-505')).toHaveLength(1);
    expect((await leadRow(ctx(s), 'LD-2026-505'))?.state).toBe('converted');
  });
  it('lock order: two sends for different lines of one lead, and a no-lead send, all finish (lead, then pool, then karigar)', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-506', [{ name: 'Ring' }, { name: 'Bangle' }]);
    const results = await releaseTogether([
      () => send(s, 'LD-2026-506', 0),
      () => send(s, 'LD-2026-506', 1),
      () => send(s, undefined, undefined),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect((await leadRow(ctx(s), 'LD-2026-506'))?.state).toBe('converted');
    expect(await sendCounts(h, s)).toEqual({ orderCopies: 3, jobs: 3, entries: 4 });
    expect(await lineAudit(ctx(s), 'LD-2026-506')).toHaveLength(2);
  });
  it('S5 AC5: a needs_glance lead is refused with the EP-29 sentence and nothing is stored', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-507', [{ name: 'Choker' }], 'needs_glance');
    const res = await send(s, 'LD-2026-507', 0);
    expect(res).toEqual(refusedWith('Check and keep this lead before converting it.'));
    await noneStored(s);
    expect((await leadRow(ctx(s), 'LD-2026-507'))?.state).toBe('needs_glance');
    expect((await lineState(ctx(s), 'LD-2026-507', 0)).route_kind).toBeNull();
  });
  it('S5: a lost lead is refused "This lead is closed." and nothing is stored', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-508', [{ name: 'Choker' }], 'lost');
    expect(await send(s, 'LD-2026-508', 0)).toEqual(refusedWith('This lead is closed.'));
    await noneStored(s);
  });
  it('S5: an unknown lead or line is not_found and nothing is stored', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-509', [{ name: 'Choker' }]);
    expect(await send(s, 'LD-2026-999', 0)).toEqual({ status: 404, body: { code: 'not_found', message: 'Lead LD-2026-999 was not found.' } });
    expect(await send(s, 'LD-2026-509', 4)).toEqual({ status: 404, body: { code: 'not_found', message: 'Lead line LD-2026-509 #4 was not found.' } });
    await noneStored(s);
  });
  it('S5: a lead without its line, or a line without its lead, is refused on lineNo "Say which line of the lead this is."', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-510', [{ name: 'Choker' }]);
    const body = { code: 'validation', field: 'lineNo', message: 'Say which line of the lead this is.' };
    expect(await send(s, 'LD-2026-510', undefined)).toEqual({ status: 400, body });
    expect(await send(s, undefined, 0)).toEqual({ status: 400, body });
    await noneStored(s);
  });
  it('S5: a refusal after the line is routed (gold above the pool) rolls the line, the lead state and the order copy back', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-511', [{ name: 'Choker' }]);
    const res = await send(s, 'LD-2026-511', 0, { goldIssuedG: '900.0000' });
    expect(res.status).toBe(422);
    await noneStored(s);
    expect((await lineState(ctx(s), 'LD-2026-511', 0)).route_kind).toBeNull();
    expect((await leadRow(ctx(s), 'LD-2026-511'))?.state).toBe('opened');
    expect(await lineAudit(ctx(s), 'LD-2026-511')).toEqual([]);
    expect(await leadAlerts(ctx(s), 'LD-2026-511')).toEqual([]);
  });
  it('the lead and its work order are tied both ways: the lead names the job with its details, the tracker card names the lead', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-513', [{ name: 'Kundan Choker' }], 'opened', s.staffId);
    const jobId = (await send(s, 'LD-2026-513', 0)).body.id as string;
    const routing = await h.call('readLeadRouting', { leadId: 'LD-2026-513' }, { session: s.staff });
    expect(routing.status).toBe(200);
    const lead = routing.body.lead as { lines: { route: { kind: string; job: Record<string, unknown> } }[] };
    expect(lead.lines[0].route).toMatchObject({
      kind: 'make',
      job: { jobId, status: 'sent', karigarName: 'Lakshmi Devi', title: 'Chettinad long haram', agreedDate: '2026-11-28', goldIssuedG: '162.4000' },
    });
    const tracker = await h.call('readJobTracker', {}, { session: s.staff });
    const cards = Object.values(tracker.body.lanes as Record<string, { id: string; leadId: string | null }[]>).flat();
    expect(cards.find((c) => c.id === jobId)?.leadId).toBe('LD-2026-513');
  });
  it('a job sent without a lead has no lead on its tracker card', async () => {
    const s = await newJobShop(h);
    const jobId = (await send(s, undefined, undefined)).body.id as string;
    const tracker = await h.call('readJobTracker', {}, { session: s.staff });
    const cards = Object.values(tracker.body.lanes as Record<string, { id: string; leadId: string | null }[]>).flat();
    expect(cards.find((c) => c.id === jobId)?.leadId).toBeNull();
  });
  it('S5: the karigar reads the job with no lead id, name or phone', async () => {
    const s = await newJobShop(h);
    await addLineLead(ctx(s), 'LD-2026-512', [{ name: 'Choker' }]);
    const sent = await send(s, 'LD-2026-512', 0);
    const jobId = sent.body.id as string;
    const mine = await h.call('readMyJob', { jobId }, { session: s.karigar });
    const bench = await h.call('readMyBench', {}, { session: s.karigar });
    expect(mine.status).toBe(200);
    expect(bench.status).toBe(200);
    const text = JSON.stringify([mine.body, bench.body]);
    expect(text).not.toContain('LD-2026-512');
    expect(text).not.toContain('Test customer');
    expect(text).not.toContain('90000');
    expect((await h.call('readLeadRouting', { leadId: 'LD-2026-512' }, { session: s.karigar })).status).toBe(403);
  });
});
