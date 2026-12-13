/**
 * Link a lead line to an in-stock piece (EP-30-S4 AC1-5, S2 AC1, AC2, AC4, AC5, S9 AC1, AC4, AC5,
 * S3 AC5 karigar half) through the production app. A link is a reference: the piece row, its status
 * and its version never change.
 */
import { LEAD_MESSAGES, LEAD_ROUTE_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runInTransaction } from '../../src/pipeline/operation-transaction.js';
import { StaleWriteError } from '../../src/db/versioned.js';
import { scheduleLeadSlaTimer } from '../../src/jobs/handlers/lead-sla.js';
import { loadLead } from '../../src/leads/lead-store.js';
import { settleLeadState } from '../../src/leads/settle-lead-state.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import {
  addKindPiece,
  addLineLead,
  lineAudit,
  lineState,
  NOT_FOUND,
  pieceEventCount,
  pieceSnapshot,
  refusedWith,
  routeLineToJob,
} from './lead-routing-helpers.js';
import { KARIGAR_REFUSED, type LeadsHarness, leadAlerts, leadAudit, leadRow, startLeadsHarness } from './lead-test-helpers.js';
describeDb('linking a lead line to stock (EP-30-S4)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const link = (leadId: string, lineNo: number, tagNo: string, as: 'staff' | 'deepak' = 'staff') =>
    (as === 'staff' ? h.asStaff : h.asDeepak)('linkLeadLineToStock', { leadId, lineNo, tagNo });
  const timerStatus = async (leadId: string) =>
    (
      await h.pool.query<{ status: string }>(
        `select status from pending_jobs where shop_id = $1 and job_name = 'lead-sla-breach' and run_key = $2`,
        [h.shop.shopId, leadId],
      )
    ).rows[0]?.status;
  const sharma = (code: string, state = 'opened') =>
    addLineLead(h, code, [{ name: 'Temple Haram', qty: 2, weight: 800000 }, { name: 'Kundan Choker', qty: 1, weight: 415900 }], state);
  it('S4 AC1, S2 AC1: Rajesh links TAG-8841 to the choker: the line is stock, the lead being_worked, the piece untouched, the timer cancelled', async () => {
    const leadId = await sharma('LD-2026-208');
    await addKindPiece(h, 'TAG-8841');
    await scheduleLeadSlaTimer(h.pool, h.shop, leadId, new Date(SERVER_NOW.getTime() - 3600_000));
    expect(await timerStatus(leadId)).toBe('pending');
    const piece = await pieceSnapshot(h, 'TAG-8841');
    const res = await link('LD-2026-208', 1, 'TAG-8841');
    expect(res).toEqual({
      status: 200,
      body: { ok: true, lead: { leadId: 'LD-2026-208', state: 'being_worked', version: 2, routedCount: 1, lineCount: 2 } },
    });
    const line = await lineState(h, 'LD-2026-208', 1);
    expect(line).toMatchObject({ route_kind: 'stock', route_job_id: null, routed_at: SERVER_NOW, routed_by: h.userId });
    expect(line.route_piece_id).not.toBeNull();
    expect(await lineState(h, 'LD-2026-208', 0)).toMatchObject({ route_kind: null, routed_at: null, routed_by: null });
    expect(await leadRow(h, 'LD-2026-208')).toMatchObject({ state: 'being_worked', taken_by: h.userId, taken_at: SERVER_NOW, version: 2 });
    expect(await pieceSnapshot(h, 'TAG-8841')).toEqual(piece);
    expect(await timerStatus(leadId)).toBe('cancelled');
  });
  it('S2 AC2: linking every line leaves a stock lead being_worked (it converts on its sale), and a lowercase tag finds its piece', async () => {
    await addLineLead(h, 'LD-2026-701', [{ name: 'Kundan Choker' }, { name: 'Antique Choker' }], 'being_worked', h.userId);
    await addKindPiece(h, 'TAG-7011');
    await addKindPiece(h, 'TAG-7012');
    expect((await link('LD-2026-701', 0, 'TAG-7011')).body).toMatchObject({ lead: { state: 'being_worked', routedCount: 1, lineCount: 2 } });
    const res = await link('LD-2026-701', 1, 'tag-7012');
    expect(res.body).toMatchObject({ ok: true, lead: { state: 'being_worked', routedCount: 2, lineCount: 2 } });
    expect((await leadRow(h, 'LD-2026-701'))?.state).toBe('being_worked');
  });
  it('S4 AC2: a needs_glance lead is refused with the EP-29 sentence and nothing changes', async () => {
    await sharma('LD-2026-702', 'needs_glance');
    await addKindPiece(h, 'TAG-7021');
    const before = await leadRow(h, 'LD-2026-702');
    expect(await link('LD-2026-702', 1, 'TAG-7021', 'deepak')).toEqual(refusedWith('Check and keep this lead before converting it.'));
    expect(LEAD_MESSAGES.convertBeforeGlance).toBe('Check and keep this lead before converting it.');
    expect(await leadRow(h, 'LD-2026-702')).toEqual(before);
    expect(await lineState(h, 'LD-2026-702', 1)).toMatchObject({ route_kind: null });
    expect(await lineAudit(h, 'LD-2026-702')).toEqual([]);
  });
  it('S4 AC3: Deepak links the same line from a screen loaded earlier: refused, the first link stays', async () => {
    await sharma('LD-2026-703');
    await addKindPiece(h, 'TAG-7031');
    await addKindPiece(h, 'TAG-7032');
    expect((await link('LD-2026-703', 1, 'TAG-7031')).status).toBe(200);
    expect(await link('LD-2026-703', 1, 'TAG-7032', 'deepak')).toEqual(refusedWith('This line asks for 1. 1 pieces are already linked.'));
    const stored = await h.pool.query(
      `select p.tag_no from lead_items i join pieces p on p.id = i.route_piece_id join leads l on l.id = i.lead_id
        where l.shop_id = $1 and l.code = 'LD-2026-703' and i.position = 1`,
      [h.shop.shopId],
    );
    expect(stored.rows).toEqual([{ tag_no: 'TAG-7031' }]);
    expect(await lineAudit(h, 'LD-2026-703')).toHaveLength(1);
  });
  it('S4 AC4: a piece that is not in stock is refused with "<tag> is not in stock." and the line stays unrouted', async () => {
    await addLineLead(h, 'LD-2026-704', [{ name: 'Kundan Choker' }]);
    for (const [tag, status] of [
      ['TAG-7041', 'billed'],
      ['TAG-7042', 'scrapped'],
      ['TAG-7043', 'stopped'],
      ['TAG-7044', 'draft'],
      ['TAG-7045', 'with_owner'],
    ] as const) {
      await addKindPiece(h, tag, 'Kundan Choker', status);
      expect(await link('LD-2026-704', 0, tag)).toEqual(refusedWith(`${tag} is not in stock.`));
    }
    expect(await lineState(h, 'LD-2026-704', 0)).toMatchObject({ route_kind: null, route_piece_id: null });
    expect((await leadRow(h, 'LD-2026-704'))?.state).toBe('opened');
    expect(await lineAudit(h, 'LD-2026-704')).toEqual([]);
    expect(await leadAlerts(h, 'LD-2026-704')).toEqual([]);
  });
  it('S4 AC5: a line of 2 takes two pieces and refuses a third; a successful link is "not reserved"', async () => {
    await sharma('LD-2026-705');
    for (const tag of ['TAG-7051', 'TAG-7052', 'TAG-7053']) await addKindPiece(h, tag, 'Temple Haram');
    expect((await link('LD-2026-705', 0, 'TAG-7051')).status).toBe(200);
    expect((await link('LD-2026-705', 0, 'TAG-7052')).body).toMatchObject({ lead: { state: 'being_worked', routedCount: 1, lineCount: 2 } });
    expect(await link('LD-2026-705', 0, 'TAG-7053')).toEqual(refusedWith('This line asks for 2. 2 pieces are already linked.'));
    const stored = await h.pool.query(
      `select p.tag_no from lead_item_pieces lp join pieces p on p.id = lp.piece_id join lead_items i on i.id = lp.lead_item_id
         join leads l on l.id = i.lead_id where l.shop_id = $1 and l.code = 'LD-2026-705' order by lp.position`,
      [h.shop.shopId],
    );
    expect(stored.rows).toEqual([{ tag_no: 'TAG-7051' }, { tag_no: 'TAG-7052' }]);
    expect(await lineState(h, 'LD-2026-705', 0)).toMatchObject({ route_kind: 'stock' });
    expect(LEAD_ROUTE_MESSAGES.notReserved('TAG-7051')).toBe('Not reserved. Anyone can still sell TAG-7051.');
  });
  it('S4: a lost lead is "This lead is closed."; an unknown lead, line or tag is not_found; the same piece may serve two leads', async () => {
    await addLineLead(h, 'LD-2026-706', [{ name: 'Ring' }], 'lost');
    await addKindPiece(h, 'TAG-7061', 'Ring');
    expect(await link('LD-2026-706', 0, 'TAG-7061')).toEqual(refusedWith('This lead is closed.'));
    expect(await link('LD-2026-999', 0, 'TAG-7061')).toEqual(NOT_FOUND('Lead', 'LD-2026-999'));
    await addLineLead(h, 'LD-2026-707', [{ name: 'Ring' }]);
    expect(await link('LD-2026-707', 3, 'TAG-7061')).toEqual(NOT_FOUND('Lead line', 'LD-2026-707 #3'));
    expect(await link('LD-2026-707', 0, 'TAG-0000')).toEqual(NOT_FOUND('Piece', 'TAG-0000'));
    await addLineLead(h, 'LD-2026-708', [{ name: 'Ring' }]);
    expect((await link('LD-2026-707', 0, 'TAG-7061')).status).toBe(200);
    // No line reserves a piece (BR-30-1): a second lead may link the same piece.
    expect((await link('LD-2026-708', 0, 'TAG-7061', 'deepak')).status).toBe(200);
  });
  it('S9 AC1: the link writes one line_linked_stock entry with actor, lead, line, tag and the state before and after', async () => {
    await sharma('LD-2026-709');
    await addKindPiece(h, 'TAG-7091');
    expect((await link('LD-2026-709', 1, 'TAG-7091')).status).toBe(200);
    expect(await lineAudit(h, 'LD-2026-709')).toEqual([
      {
        kind: 'line_linked_stock',
        actor_id: h.userId,
        actor_name: 'Rajesh Verma',
        actor_role: 'staff',
        at: SERVER_NOW,
        entity_type: 'lead',
        entity_id: 'LD-2026-709',
        reference: 'TAG-7091',
        detail: '{"lineNo":1}',
        before_value: { state: 'opened', pieceId: null },
        after_value: { state: 'being_worked', pieceId: 'TAG-7091' },
      },
    ]);
    // Ids only: no customer name or phone is in the entry (S9 rule).
    expect(JSON.stringify(await leadAudit(h, 'LD-2026-709'))).not.toMatch(/Test customer|90000/);
  });
  it('S9 AC4: a refused link leaves no entry, no event and no change', async () => {
    await sharma('LD-2026-710');
    await addKindPiece(h, 'TAG-7101');
    expect((await link('LD-2026-710', 1, 'TAG-7101')).status).toBe(200);
    const audits = (await lineAudit(h, 'LD-2026-710')).length;
    const alerts = (await leadAlerts(h, 'LD-2026-710')).length;
    expect((await link('LD-2026-710', 1, 'TAG-7101', 'deepak')).status).toBe(422);
    expect((await lineAudit(h, 'LD-2026-710')).length).toBe(audits);
    expect((await leadAlerts(h, 'LD-2026-710')).length).toBe(alerts);
  });
  it('S9 AC5: the owner reads the Leads group for the lead with the line entries; staff are refused', async () => {
    await sharma('LD-2026-711');
    await addKindPiece(h, 'TAG-7111');
    expect((await link('LD-2026-711', 1, 'TAG-7111')).status).toBe(200);
    const res = await h.asOwner('listAuditEntries', { group: 'leads', entity: 'LD-2026-711' });
    expect(res.status).toBe(200);
    expect((res.body.items as Array<{ kind: string; entityId: string }>).map((i) => [i.kind, i.entityId])).toEqual([['line_linked_stock', 'LD-2026-711']]);
    expect((await h.asStaff('listAuditEntries', { group: 'leads', entity: 'LD-2026-711' })).status).toBe(403);
  });
  it('S4: a link writes no piece event and no piece transition', async () => {
    await addLineLead(h, 'LD-2026-712', [{ name: 'Ring' }]);
    await addKindPiece(h, 'TAG-7121', 'Ring');
    const events = await pieceEventCount(h);
    expect((await link('LD-2026-712', 0, 'TAG-7121')).status).toBe(200);
    expect(await pieceEventCount(h)).toBe(events);
    const moves = await h.pool.query(
      `select 1 from piece_state_transitions t join pieces p on p.id = t.piece_id where p.shop_id = $1 and p.tag_no = 'TAG-7121'`,
      [h.shop.shopId],
    );
    expect(moves.rows).toEqual([]);
  });
  it('S3 AC5: a karigar is forbidden on the link and gets no data, and nothing changes', async () => {
    await addLineLead(h, 'LD-2026-713', [{ name: 'Ring' }]);
    await addKindPiece(h, 'TAG-7131', 'Ring');
    expect(await h.call('linkLeadLineToStock', { leadId: 'LD-2026-713', lineNo: 0, tagNo: 'TAG-7131' }, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
    expect(await lineState(h, 'LD-2026-713', 0)).toMatchObject({ route_kind: null });
  });
  it('S2 AC5: the line update is rolled back when the lead version changed since it was read', async () => {
    await addLineLead(h, 'LD-2026-714', [{ name: 'Ring' }]);
    const pieceId = await addKindPiece(h, 'TAG-7141', 'Ring');
    const ctx = { by: { id: h.userId, name: 'Rajesh Verma', role: 'staff' as const }, at: SERVER_NOW, shop: h.shop };
    const stale = await loadLead(h.pool, h.shop, 'LD-2026-714');
    // Someone else changes the lead after it was read.
    await h.pool.query(`update leads set note = 'changed' where shop_id = $1 and code = 'LD-2026-714'`, [h.shop.shopId]);
    await expect(
      runInTransaction(
        h.pool,
        async (tx) => {
          await tx.client.query(
            `update lead_items set route_kind = 'stock', route_piece_id = $2, routed_at = now(), routed_by = $3
              where shop_id = $1 and lead_id = $4`,
            [h.shop.shopId, pieceId, h.userId, stale.id],
          );
          await settleLeadState(tx, ctx, stale);
        },
        () => {},
      ),
    ).rejects.toBeInstanceOf(StaleWriteError);
    expect(await lineState(h, 'LD-2026-714', 0)).toMatchObject({ route_kind: null, route_piece_id: null });
    expect((await leadRow(h, 'LD-2026-714'))?.state).toBe('opened');
  });
  it('S2 AC4: a lead with no lines never converts', async () => {
    await addLineLead(h, 'LD-2026-715', [], 'being_worked', h.userId);
    const ctx = { by: { id: h.userId, name: 'Rajesh Verma', role: 'staff' as const }, at: SERVER_NOW, shop: h.shop };
    const lead = await loadLead(h.pool, h.shop, 'LD-2026-715');
    const settled = await runInTransaction(h.pool, (tx) => settleLeadState(tx, ctx, lead), () => {});
    expect(settled).toMatchObject({ state: 'being_worked', routedCount: 0, lineCount: 0 });
    expect(await leadAlerts(h, 'LD-2026-715')).toEqual([]);
  });
  it('a tag already linked to the lead is refused on the same line or another, and a make lead refuses a link', async () => {
    await addLineLead(h, 'LD-2026-716', [{ name: 'Bangle', qty: 2 }, { name: 'Ring' }]);
    await addKindPiece(h, 'TAG-7161', 'Bangle');
    expect((await link('LD-2026-716', 0, 'TAG-7161')).status).toBe(200);
    expect(await link('LD-2026-716', 0, 'tag-7161')).toEqual(refusedWith('TAG-7161 is already linked to this lead.'));
    expect(await link('LD-2026-716', 1, 'TAG-7161')).toEqual(refusedWith('TAG-7161 is already linked to this lead.'));
    await addLineLead(h, 'LD-2026-717', [{ name: 'Ring' }, { name: 'Bangle' }], 'being_worked', h.userId);
    await routeLineToJob(h, 'LD-2026-717', 0, 'MO-2026-717');
    await addKindPiece(h, 'TAG-7171', 'Bangle');
    expect(await link('LD-2026-717', 1, 'TAG-7171')).toEqual(refusedWith('This lead is already being made. Start a new lead to sell it from stock.'));
  });
});
