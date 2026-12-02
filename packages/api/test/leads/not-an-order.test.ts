/**
 * Not an order (EP-29-S10, S14 AC3) through the production app: the lead is lost with the reason
 * "Not an order", its timer is cancelled, it leaves "Needs a glance", a converted lead is refused,
 * a second call changes nothing, and the message, photo and inbound row stay.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addStoredFile, describeDb } from '../db/db-test-helpers.js';
import { refused } from '../users/user-test-helpers.js';
import { addLeadRow, intakeLead, KARIGAR_REFUSED, type LeadsHarness, leadAudit, leadRow, startLeadsHarness } from './lead-test-helpers.js';
describeDb('Not an order (EP-29-S10)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const timerStatus = async (code: string) =>
    (
      await h.pool.query<{ status: string }>(
        `select p.status from pending_jobs p join leads l on l.id::text = p.run_key
          where p.shop_id = $1 and p.job_name = 'lead-sla-breach' and l.code = $2`,
        [h.shop.shopId, code],
      )
    ).rows[0]?.status;
  const tab = async (name: string) => {
    const res = await h.asStaff('listLeads', { tab: name, pageSize: 200 });
    return { glance: (res.body.counts as { glance: number }).glance, codes: (res.body.items as Array<{ leadId: string }>).map((r) => r.leadId) };
  };
  it('AC1, AC2, S14 AC3: "good morning sir" closed by Deepak: lost, "Not an order", timer cancelled, out of Needs a glance, one entry', async () => {
    const code = await intakeLead(h, { providerMessageId: 'wamid.N1', senderPhone: '919840155541', text: 'good morning sir' });
    expect(await timerStatus(code)).toBe('pending');
    const glanceBefore = await tab('glance');
    expect(glanceBefore.codes).toContain(code);
    expect(await h.asDeepak('markLeadNotAnOrder', { leadId: code })).toEqual({ status: 200, body: { ok: true } });
    expect(await leadRow(h, code)).toMatchObject({ state: 'lost', lost_reason: 'Not an order' });
    expect(await timerStatus(code)).toBe('cancelled');
    const glanceAfter = await tab('glance');
    expect(glanceAfter.glance).toBe(glanceBefore.glance - 1);
    expect(glanceAfter.codes).not.toContain(code);
    expect((await tab('worked')).codes).not.toContain(code);
    expect((await tab('all')).codes).toContain(code);
    const entries = (await leadAudit(h, code)).filter((e) => e.kind !== 'lead_created');
    expect(entries).toEqual([
      expect.objectContaining({
        kind: 'lead_not_an_order',
        actor_id: h.deepakId,
        actor_name: 'Deepak Rao',
        actor_role: 'staff',
        entity_type: 'lead',
        reason: 'Not an order',
        before_value: { state: 'needs_glance' },
        after_value: { state: 'lost' },
      }),
    ]);
  });
  it('AC3: a converted lead is refused with "A converted lead cannot be marked lost." and nothing changes', async () => {
    await addLeadRow(h, { code: 'LD-2026-751', state: 'converted' });
    const before = await leadRow(h, 'LD-2026-751');
    expect(await h.asStaff('markLeadNotAnOrder', { leadId: 'LD-2026-751' })).toEqual(refused('A converted lead cannot be marked lost.'));
    expect(await leadRow(h, 'LD-2026-751')).toEqual(before);
    expect(await leadAudit(h, 'LD-2026-751')).toEqual([]);
  });
  it('AC4: a second call returns the lead unchanged and writes no second entry', async () => {
    const code = await intakeLead(h, { providerMessageId: 'wamid.N4', senderPhone: '919840155542', text: 'hello' });
    await h.asStaff('markLeadNotAnOrder', { leadId: code });
    const once = await leadRow(h, code);
    expect(await h.asDeepak('markLeadNotAnOrder', { leadId: code })).toEqual({ status: 200, body: { ok: true } });
    expect(await leadRow(h, code)).toEqual(once);
    expect((await leadAudit(h, code)).filter((e) => e.kind === 'lead_not_an_order')).toHaveLength(1);
  });
  it('AC5: Sanjay reads the closed lead later: the message, the photo and the inbound row are still there', async () => {
    await addStoredFile(h.pool, h.shop, 'FILE-2026-07501');
    const code = await intakeLead(h, {
      providerMessageId: 'wamid.N5',
      senderPhone: '919840155543',
      text: 'Is the shop open on Sunday?',
      fileCodes: ['FILE-2026-07501'],
    });
    await h.asStaff('markLeadNotAnOrder', { leadId: code });
    const lead = (await h.call('readLead', { leadId: code }, { session: h.owner })).body.lead as Record<string, unknown>;
    expect(lead).toMatchObject({
      state: 'lost',
      lostReason: 'Not an order',
      message: 'Is the shop open on Sunday?',
      senderLabel: '+91 98401 55543',
      attachmentFileIds: ['FILE-2026-07501'],
    });
    const inbound = await h.pool.query(
      `select m.raw_text from inbound_messages m join leads l on l.id = m.lead_id where l.shop_id = $1 and l.code = $2`,
      [h.shop.shopId, code],
    );
    expect(inbound.rows).toEqual([{ raw_text: 'Is the shop open on Sunday?' }]);
  });
  it('a karigar is refused with forbidden; an unknown lead is not_found', async () => {
    const code = await intakeLead(h, { providerMessageId: 'wamid.N6', senderPhone: '919840155544', text: 'hi' });
    expect(await h.call('markLeadNotAnOrder', { leadId: code }, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
    expect((await leadRow(h, code))?.state).toBe('needs_glance');
    const res = await h.asStaff('markLeadNotAnOrder', { leadId: 'LD-2026-799' });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('not_found');
  });
});
