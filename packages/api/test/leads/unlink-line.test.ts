/**
 * Unlink a stock line (EP-30-S7 AC1-5, S2 AC3, S9 AC3) through the production app: the line is
 * unrouted, a converted lead goes back to being worked, the piece row is untouched and one
 * line_unlinked entry is written.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import {
  addKindPiece,
  addLineLead,
  lineAudit,
  lineState,
  NOT_FOUND,
  pieceSnapshot,
  refusedWith,
  routeLineToJob,
  routeLineToPiece,
} from './lead-routing-helpers.js';
import { KARIGAR_REFUSED, type LeadsHarness, leadAlerts, leadRow, startLeadsHarness } from './lead-test-helpers.js';
describeDb('unlinking a lead line (EP-30-S7)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const unlink = (leadId: string, lineNo: number) => h.asStaff('unlinkLeadLine', { leadId, lineNo });
  /** LD-2026-208 as the story has it: converted, the choker linked to TAG-8841, the haram made as a job. */
  const convertedSharma = async (code: string, tag: string) => {
    await addLineLead(h, code, [{ name: 'Temple Haram', qty: 2 }, { name: 'Kundan Choker' }], 'converted', h.userId);
    await routeLineToJob(h, code, 0, `MO-2026-${code.slice(-3)}`);
    await routeLineToPiece(h, code, 1, await addKindPiece(h, tag));
  };
  it('S7 AC1, AC2, S2 AC3: unlinking the choker clears the route, returns the lead to being_worked and leaves the piece alone', async () => {
    await convertedSharma('LD-2026-801', 'TAG-8841');
    const piece = await pieceSnapshot(h, 'TAG-8841');
    const res = await unlink('LD-2026-801', 1);
    expect(res).toEqual({
      status: 200,
      body: { ok: true, lead: { leadId: 'LD-2026-801', state: 'being_worked', version: 2, routedCount: 1, lineCount: 2 } },
    });
    expect(await lineState(h, 'LD-2026-801', 1)).toMatchObject({ route_kind: null, route_piece_id: null, route_job_id: null, routed_at: null, routed_by: null });
    expect((await leadRow(h, 'LD-2026-801'))?.state).toBe('being_worked');
    expect(await pieceSnapshot(h, 'TAG-8841')).toEqual(piece);
    // The screen foot reads "1 of 2 lines routed".
    const read = await h.asStaff('readLeadRouting', { leadId: 'LD-2026-801' });
    expect(read.body.lead).toMatchObject({ lineCount: 2, routedCount: 1, state: 'being_worked' });
    expect((await leadAlerts(h, 'LD-2026-801')).map((a) => a.payload)).toEqual([{ state: 'being_worked', source: 'whatsapp', slaPhase: 'met' }]);
  });
  it('S9 AC3: the unlink writes one line_unlinked entry with the tag before, none after, and the state before and after', async () => {
    await convertedSharma('LD-2026-802', 'TAG-8802');
    expect((await unlink('LD-2026-802', 1)).status).toBe(200);
    expect(await lineAudit(h, 'LD-2026-802')).toEqual([
      {
        kind: 'line_unlinked',
        actor_id: h.userId,
        actor_name: 'Rajesh Verma',
        actor_role: 'staff',
        at: SERVER_NOW,
        entity_type: 'lead',
        entity_id: 'LD-2026-802',
        reference: 'TAG-8802',
        detail: '{"lineNo":1}',
        before_value: { state: 'converted', pieceId: 'TAG-8802' },
        after_value: { state: 'being_worked', pieceId: null },
      },
    ]);
  });
  it('S7 AC3: a make line is refused with "Only a line linked to stock can be unlinked." and the job is unchanged', async () => {
    await convertedSharma('LD-2026-803', 'TAG-8803');
    const before = await lineState(h, 'LD-2026-803', 0);
    expect(await unlink('LD-2026-803', 0)).toEqual(refusedWith('Only a line linked to stock can be unlinked.'));
    expect(await lineState(h, 'LD-2026-803', 0)).toEqual(before);
    expect(before.route_kind).toBe('make');
    expect((await leadRow(h, 'LD-2026-803'))?.state).toBe('converted');
    expect(await lineAudit(h, 'LD-2026-803')).toEqual([]);
  });
  it('S7 AC4: a line with no route is refused with "That line is not linked to stock."', async () => {
    await addLineLead(h, 'LD-2026-804', [{ name: 'Ring' }], 'being_worked', h.userId);
    expect(await unlink('LD-2026-804', 0)).toEqual(refusedWith('That line is not linked to stock.'));
    expect(await lineAudit(h, 'LD-2026-804')).toEqual([]);
  });
  it('S7 AC5: a lost lead is refused with "This lead is closed." and nothing changes', async () => {
    await addLineLead(h, 'LD-2026-805', [{ name: 'Ring' }], 'lost');
    await routeLineToPiece(h, 'LD-2026-805', 0, await addKindPiece(h, 'TAG-8805', 'Ring'));
    const before = await lineState(h, 'LD-2026-805', 0);
    expect(await unlink('LD-2026-805', 0)).toEqual(refusedWith('This lead is closed.'));
    expect(await lineState(h, 'LD-2026-805', 0)).toEqual(before);
  });
  it('S2: unlinking one of several routed lines of a being_worked lead keeps it being_worked with no event, and the line can be linked again', async () => {
    await addLineLead(h, 'LD-2026-806', [{ name: 'Ring' }, { name: 'Bangle' }], 'being_worked', h.userId);
    await routeLineToPiece(h, 'LD-2026-806', 0, await addKindPiece(h, 'TAG-8806', 'Ring'));
    await routeLineToPiece(h, 'LD-2026-806', 1, await addKindPiece(h, 'TAG-8816', 'Bangle'));
    expect((await unlink('LD-2026-806', 0)).body).toMatchObject({ lead: { state: 'being_worked', routedCount: 1, lineCount: 2, version: 1 } });
    expect(await leadAlerts(h, 'LD-2026-806')).toEqual([]);
    expect((await unlink('LD-2026-806', 1)).body).toMatchObject({ lead: { state: 'being_worked', routedCount: 0 } });
    expect((await h.asStaff('linkLeadLineToStock', { leadId: 'LD-2026-806', lineNo: 0, tagNo: 'TAG-8806' })).status).toBe(200);
    expect((await lineAudit(h, 'LD-2026-806')).map((e) => e.kind).sort()).toEqual(['line_linked_stock', 'line_unlinked', 'line_unlinked']);
  });
  it('S7: a linked piece that was sold can still be unlinked; an unknown lead or line is not_found; a karigar is forbidden', async () => {
    await addLineLead(h, 'LD-2026-807', [{ name: 'Ring' }], 'converted', h.userId);
    await routeLineToPiece(h, 'LD-2026-807', 0, await addKindPiece(h, 'TAG-8807', 'Ring', 'billed'));
    expect((await unlink('LD-2026-807', 0)).body).toMatchObject({ lead: { state: 'being_worked', routedCount: 0 } });
    expect((await pieceSnapshot(h, 'TAG-8807')).status).toBe('billed');
    expect(await unlink('LD-2026-899', 0)).toEqual(NOT_FOUND('Lead', 'LD-2026-899'));
    expect(await unlink('LD-2026-807', 5)).toEqual(NOT_FOUND('Lead line', 'LD-2026-807 #5'));
    await addLineLead(h, 'LD-2026-808', [{ name: 'Ring' }], 'converted', h.userId);
    await routeLineToPiece(h, 'LD-2026-808', 0, await addKindPiece(h, 'TAG-8808', 'Ring'));
    expect(await h.call('unlinkLeadLine', { leadId: 'LD-2026-808', lineNo: 0 }, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
    expect(await lineState(h, 'LD-2026-808', 0)).toMatchObject({ route_kind: 'stock' });
  });
});
