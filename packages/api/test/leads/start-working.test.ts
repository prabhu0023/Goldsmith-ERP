/** Start working a lead (EP-28-S10, S13 AC3, S14) through the production app. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { releaseTogether } from '../support/concurrency.js';
import { refused } from '../users/user-test-helpers.js';
import {
  addLeadRow,
  KARIGAR_REFUSED,
  type LeadsHarness,
  leadAlerts,
  leadAudit,
  leadRow,
  startLeadsHarness,
} from './lead-test-helpers.js';
describeDb('starting work on a lead (EP-28-S10)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const timerStatus = async (leadId: string) =>
    (
      await h.pool.query<{ status: string }>(
        `select status from pending_jobs where shop_id = $1 and job_name = 'lead-sla-breach' and run_key = $2`,
        [h.shop.shopId, leadId],
      )
    ).rows[0]?.status;
  const inboxRow = async (code: string) =>
    ((await h.asStaff('listLeads', { tab: 'all', pageSize: 200 })).body.items as Array<Record<string, unknown>>).find(
      (r) => r.leadId === code,
    );
  it('S10 AC1: Deepak starts his opened counter lead: being_worked, taken by him now, timer cancelled', async () => {
    const created = await h.asDeepak('createLead', { customerName: 'Mrs Lakshmi Narayanan', items: [{ name: 'Peacock Ruby Pendant', qty: 1 }] });
    const code = created.body.id as string;
    const id = (await leadRow(h, code))?.id as string;
    expect(await timerStatus(id)).toBe('pending');
    const res = await h.asDeepak('startWorkingLead', { leadId: code });
    expect(res).toEqual({
      status: 200,
      body: {
        ok: true,
        lead: { leadId: code, state: 'being_worked', takenByName: 'Deepak Rao', takenAt: SERVER_NOW.toISOString(), version: 2 },
      },
    });
    expect(await leadRow(h, code)).toMatchObject({ state: 'being_worked', taken_by: h.deepakId, taken_at: SERVER_NOW, version: 2 });
    expect(await timerStatus(id)).toBe('cancelled');
    expect(await inboxRow(code)).toMatchObject({ ageLabel: 'taken just now by Deepak', sla: { phase: 'met', label: 'being worked' } });
  });
  it('S10 rule: a lead nobody took gets the caller as taker; a creator already recorded is kept', async () => {
    await addLeadRow(h, { code: 'LD-2026-801', state: 'opened' });
    await h.asDeepak('startWorkingLead', { leadId: 'LD-2026-801' });
    expect((await leadRow(h, 'LD-2026-801'))?.taken_by).toBe(h.deepakId);
    const created = await h.asStaff('createLead', { customerName: 'Walk-in', items: [{ name: 'Ring', qty: 1 }] });
    const res = await h.asDeepak('startWorkingLead', { leadId: created.body.id });
    expect((res.body.lead as { takenByName: string }).takenByName).toBe('Rajesh Verma');
    expect((await leadRow(h, created.body.id as string))?.taken_by).toBe(h.userId);
  });
  it('S10 AC2: a needs_glance lead is refused with "Check and keep this lead first." and stays as it was', async () => {
    await addLeadRow(h, { code: 'LD-2026-808', state: 'needs_glance' });
    const before = await leadRow(h, 'LD-2026-808');
    expect(await h.asStaff('startWorkingLead', { leadId: 'LD-2026-808' })).toEqual(refused('Check and keep this lead first.'));
    expect(await leadRow(h, 'LD-2026-808')).toEqual(before);
    expect(await leadAudit(h, 'LD-2026-808')).toEqual([]);
  });
  it('S10 AC3, S13 AC3: Rajesh and Deepak start the same lead at once: one takes it, both see who, one entry and one event', async () => {
    await addLeadRow(h, { code: 'LD-2026-803', state: 'opened' });
    const results = await releaseTogether([
      () => h.asStaff('startWorkingLead', { leadId: 'LD-2026-803' }),
      () => h.asDeepak('startWorkingLead', { leadId: 'LD-2026-803' }),
    ]);
    for (const r of results) expect(r.status).toBe(200);
    const takers = results.map((r) => (r.body.lead as { takenByName: string }).takenByName);
    expect(new Set(takers).size).toBe(1);
    const stored = await leadRow(h, 'LD-2026-803');
    expect(stored?.state).toBe('being_worked');
    expect([h.userId, h.deepakId]).toContain(stored?.taken_by);
    const entries = await leadAudit(h, 'LD-2026-803');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: 'lead_work_started',
      before_value: { state: 'opened' },
      after_value: { state: 'being_worked', takenBy: takers[0] },
    });
    const alerts = await leadAlerts(h, 'LD-2026-803');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ entity_type: 'lead', entity_version: stored?.version, payload: { state: 'being_worked', source: stored?.source, slaPhase: 'met' } });
    // The other inbox shows who took it.
    expect((await inboxRow('LD-2026-803'))?.ageLabel).toBe(`taken just now by ${takers[0].split(' ')[0]}`);
  });
  it('S10 AC4: a being_worked, converted or lost lead is returned unchanged, with no entry and no event', async () => {
    for (const [code, state] of [
      ['LD-2026-811', 'being_worked'],
      ['LD-2026-812', 'converted'],
      ['LD-2026-813', 'lost'],
    ] as const) {
      await addLeadRow(h, { code, state, takenBy: h.userId });
      const before = await leadRow(h, code);
      const res = await h.asDeepak('startWorkingLead', { leadId: code });
      expect(res).toEqual({
        status: 200,
        body: { ok: true, lead: { leadId: code, state, takenByName: 'Rajesh Verma', takenAt: null, version: before?.version } },
      });
      expect(await leadRow(h, code)).toEqual(before);
      expect(await leadAudit(h, code)).toEqual([]);
      expect(await leadAlerts(h, code)).toEqual([]);
    }
  });
  it('S10 AC5: a lead already marked late keeps its breach time and stops showing the late label', async () => {
    const breached = new Date(SERVER_NOW.getTime() - 3600_000);
    await addLeadRow(h, { code: 'LD-2026-815', state: 'opened', arrivedAt: new Date(SERVER_NOW.getTime() - 9 * 3600_000) });
    await h.pool.query(`update leads set sla_breached_at = $3 where shop_id = $1 and code = $2`, [h.shop.shopId, 'LD-2026-815', breached]);
    expect((await inboxRow('LD-2026-815'))?.sla).toMatchObject({ phase: 'late' });
    expect((await h.asStaff('startWorkingLead', { leadId: 'LD-2026-815' })).status).toBe(200);
    expect((await leadRow(h, 'LD-2026-815'))?.sla_breached_at).toEqual(breached);
    expect((await inboxRow('LD-2026-815'))?.sla).toEqual({ phase: 'met', leftH: 0, dueAt: expect.any(String), label: 'being worked' });
  });
  it('an unknown lead is not_found; a karigar is refused with forbidden', async () => {
    expect(await h.asStaff('startWorkingLead', { leadId: 'LD-2026-899' })).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Lead LD-2026-899 was not found.' },
    });
    await addLeadRow(h, { code: 'LD-2026-816', state: 'opened' });
    expect(await h.call('startWorkingLead', { leadId: 'LD-2026-816' }, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
    expect((await leadRow(h, 'LD-2026-816'))?.state).toBe('opened');
  });
});
