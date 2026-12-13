/**
 * Live events of lead routing (EP-30-S2 live, S4, S7): one `lead.alert` per state change for staff
 * and owner, none while the state stays the same, none to a karigar, and no piece event from a link.
 */
import { roleChannel } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addKindPiece, addLineLead, pieceEventCount } from './lead-routing-helpers.js';
import { type LeadsHarness, leadAlerts, leadRow, startLeadsHarness } from './lead-test-helpers.js';
describeDb('live events of lead routing (EP-30)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  it('writes one lead.alert for each state change, none when the state stays being_worked, and no piece event', async () => {
    await addLineLead(h, 'LD-2026-951', [{ name: 'Ring' }, { name: 'Bangle' }, { name: 'Choker' }]);
    for (const [tag, kind] of [['TAG-9511', 'Ring'], ['TAG-9512', 'Bangle'], ['TAG-9513', 'Choker']] as const) await addKindPiece(h, tag, kind);
    const events = await pieceEventCount(h);
    const link = (lineNo: number, tagNo: string) => h.asStaff('linkLeadLineToStock', { leadId: 'LD-2026-951', lineNo, tagNo });
    const states = async () => (await leadAlerts(h, 'LD-2026-951')).map((a) => (a.payload as { state: string }).state);
    await link(0, 'TAG-9511');
    expect(await states()).toEqual(['being_worked']);
    await link(1, 'TAG-9512');
    expect(await states()).toEqual(['being_worked']);
    await link(2, 'TAG-9513');
    // A stock lead converts on its sale, not on its links (EP-30 sell from stock).
    expect(await states()).toEqual(['being_worked']);
    await h.asStaff('unlinkLeadLine', { leadId: 'LD-2026-951', lineNo: 2 });
    await h.asStaff('unlinkLeadLine', { leadId: 'LD-2026-951', lineNo: 1 });
    expect(await states()).toEqual(['being_worked']);
    expect(await pieceEventCount(h)).toBe(events);
  });
  it('S2: the event carries the new lead version, only state, source and SLA phase, and goes to staff and owner, not a karigar', async () => {
    await addLineLead(h, 'LD-2026-952', [{ name: 'Ring' }]);
    await addKindPiece(h, 'TAG-9521', 'Ring');
    expect((await h.asStaff('linkLeadLineToStock', { leadId: 'LD-2026-952', lineNo: 0, tagNo: 'TAG-9521' })).status).toBe(200);
    const alerts = await leadAlerts(h, 'LD-2026-952');
    expect(alerts).toEqual([
      {
        topic: 'lead.alert',
        payload: { state: 'being_worked', source: 'whatsapp', slaPhase: 'met' },
        entity_type: 'lead',
        entity_id: 'LD-2026-952',
        entity_version: (await leadRow(h, 'LD-2026-952'))?.version,
        audience: { channels: [roleChannel('staff'), roleChannel('owner')] },
        created_at: SERVER_NOW,
      },
    ]);
    expect(JSON.stringify(alerts)).not.toMatch(/Test customer|90000/);
  });
  it('a refused link or a karigar call writes no event', async () => {
    await addLineLead(h, 'LD-2026-953', [{ name: 'Ring' }]);
    expect((await h.asStaff('linkLeadLineToStock', { leadId: 'LD-2026-953', lineNo: 0, tagNo: 'TAG-0000' })).status).toBe(404);
    expect((await h.call('linkLeadLineToStock', { leadId: 'LD-2026-953', lineNo: 0, tagNo: 'TAG-0000' }, { session: h.karigar })).status).toBe(403);
    expect(await leadAlerts(h, 'LD-2026-953')).toEqual([]);
  });
});
