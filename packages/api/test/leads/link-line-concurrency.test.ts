/**
 * Link races (EP-30-S4 non-functional, S2 non-functional, S8): two staff on one line, two staff on
 * the last two lines of a lead, and a link against a sale of the same piece.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { expectExactlyOne, raceRuns, releaseTogether } from '../support/concurrency.js';
import { SALE } from '../stock/stock-out-test-helpers.js';
import { addKindPiece, addLineLead, lineAudit, lineState, pieceSnapshot, refusedWith, routeLineToPiece } from './lead-routing-helpers.js';
import { type LeadsHarness, leadAlerts, leadRow, startLeadsHarness } from './lead-test-helpers.js';
describeDb('link races (EP-30)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const link = (as: 'staff' | 'deepak', leadId: string, lineNo: number, tagNo: string) =>
    (as === 'staff' ? h.asStaff : h.asDeepak)('linkLeadLineToStock', { leadId, lineNo, tagNo });
  it('S4: two staff link different pieces to one line at once: one wins, the other is "That line has already been routed."', async () => {
    for (let run = 0; run < raceRuns(); run++) {
      // Run 0 is the recorded case; later runs use a fresh lead and pieces.
      const lead = `LD-2026-9${run}1`;
      const first = `TAG-9${run}11`;
      const second = `TAG-9${run}12`;
      await addLineLead(h, lead, [{ name: 'Kundan Choker' }]);
      await addKindPiece(h, first);
      await addKindPiece(h, second);
      const { losers } = expectExactlyOne(await releaseTogether([() => link('staff', lead, 0, first), () => link('deepak', lead, 0, second)]));
      expect(losers).toEqual([refusedWith('That line has already been routed.')]);
      expect(await lineAudit(h, lead)).toHaveLength(1);
      expect(await leadAlerts(h, lead)).toHaveLength(1);
      expect((await leadRow(h, lead))?.state).toBe('converted');
      expect(await lineState(h, lead, 0)).toMatchObject({ route_kind: 'stock' });
    }
  });
  it('S2: two staff route the last two lines at once: both commit in turn and the lead is converted once', async () => {
    await addLineLead(h, 'LD-2026-902', [{ name: 'Ring' }, { name: 'Bangle' }, { name: 'Choker' }], 'being_worked', h.userId);
    await routeLineToPiece(h, 'LD-2026-902', 0, await addKindPiece(h, 'TAG-9020', 'Ring'));
    await addKindPiece(h, 'TAG-9021', 'Bangle');
    await addKindPiece(h, 'TAG-9022', 'Choker');
    const results = await releaseTogether([() => link('staff', 'LD-2026-902', 1, 'TAG-9021'), () => link('deepak', 'LD-2026-902', 2, 'TAG-9022')]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect((await leadRow(h, 'LD-2026-902'))?.state).toBe('converted');
    const alerts = await leadAlerts(h, 'LD-2026-902');
    expect(alerts.map((a) => (a.payload as { state: string }).state)).toEqual(['converted']);
    expect(await lineAudit(h, 'LD-2026-902')).toHaveLength(2);
    // Whichever committed second saw the other's line and made the lead converted.
    const states = results.map((r) => (r.body.lead as { state: string; routedCount: number }).state).sort();
    expect(states).toEqual(['being_worked', 'converted']);
  });
  it('S8: a link racing a stock-out of the same piece never blocks the sale; the line then reads sold', async () => {
    await addLineLead(h, 'LD-2026-903', [{ name: 'Kundan Choker' }]);
    await addKindPiece(h, 'TAG-9031');
    const [linked, sold] = await releaseTogether([
      () => link('staff', 'LD-2026-903', 0, 'TAG-9031'),
      () => h.call('stockOut', { tagNos: ['TAG-9031'], ...SALE }, { session: h.deepak }),
    ]);
    expect(sold.status).toBe(200);
    expect((await pieceSnapshot(h, 'TAG-9031')).status).toBe('billed');
    // Either the link landed first (then the line is gone) or it saw the sale and was refused.
    if (linked.status === 200) {
      const line = ((await h.asStaff('readLeadRouting', { leadId: 'LD-2026-903' })).body.lead as { lines: Array<{ route: { piece: { gone: string } } }> }).lines[0];
      expect(line.route.piece.gone).toBe('sold');
      expect((await leadRow(h, 'LD-2026-903'))?.state).toBe('converted');
    } else {
      expect(linked).toEqual(refusedWith('TAG-9031 is not in stock.'));
      expect(await lineState(h, 'LD-2026-903', 0)).toMatchObject({ route_kind: null });
    }
  });
});
