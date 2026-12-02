/**
 * Confirm lead (EP-29-S9, S14 AC1, AC2, AC5) through the production app: keep a lead that needs a
 * glance with the checked values, the refusals with their sentences, the G7 phone link, two keeps
 * at once, and the lead_confirmed entry with read and kept values.
 */
import { shopDateTime } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCustomer } from '../customers/customer-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { releaseTogether } from '../support/concurrency.js';
import { refused } from '../users/user-test-helpers.js';
import {
  addLeadRow,
  intakeLead,
  KARIGAR_REFUSED,
  type LeadsHarness,
  leadAlerts,
  leadAudit,
  leadItems,
  leadRow,
  type SeededApp,
  startLeadsHarness,
  startSeededApp,
} from './lead-test-helpers.js';
const NOV_20 = new Date(shopDateTime('2026-11-20', 0, 0));
const NOV_18 = new Date(shopDateTime('2026-11-18', 0, 0));
const SHARMA_ITEMS = [
  { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '80.0000' },
  { name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: '41.5900' },
];
describeDb('keeping LD-2026-208 on the seed (EP-29-S9 AC1, S14 AC1)', () => {
  let app: SeededApp;
  beforeAll(async () => {
    app = await startSeededApp();
    // The story's given: Ramesh said 20 Nov 2026.
    await app.pool.query(`update leads set needed_by = $2 where shop_id = $1 and code = 'LD-2026-208'`, [app.shop.shopId, NOV_20]);
  }, 60_000);
  afterAll(async () => {
    await app?.close();
  });
  it('the needed-by date changed to 18 Nov 2026: opened, clean, no flag, the correction by Rajesh, one entry', async () => {
    const read = await app.call('readLead', { leadId: 'LD-2026-208' }, app.sessions.rajesh);
    const lead = read.body.lead as { version: number; items: unknown };
    expect(lead.items).toEqual(SHARMA_ITEMS);
    const res = await app.call(
      'confirmLead',
      { leadId: 'LD-2026-208', version: lead.version, customerName: 'Ramesh Sharma', phone: '+91 98401 55504', neededBy: '2026-11-18', items: SHARMA_ITEMS },
      app.sessions.rajesh,
    );
    expect(res).toEqual({ status: 200, body: { ok: true, lead: { leadId: 'LD-2026-208', state: 'opened', confidence: 'clean', version: lead.version + 1 } } });
    const stored = await app.pool.query(
      'select state, confidence, needed_by, taken_by, taken_at from leads where shop_id = $1 and code = $2',
      [app.shop.shopId, 'LD-2026-208'],
    );
    expect(stored.rows[0]).toEqual({ state: 'opened', confidence: 'clean', needed_by: NOV_18, taken_by: app.userIds.rajesh, taken_at: SERVER_NOW });
    const fields = await app.pool.query(
      `select f.field_key, f.flagged, f.corrected_value, f.corrected_by from lead_fields f join leads l on l.id = f.lead_id
        where l.shop_id = $1 and l.code = 'LD-2026-208' order by f.position`,
      [app.shop.shopId],
    );
    expect(fields.rows.every((f) => f.flagged === false)).toBe(true);
    expect(fields.rows.filter((f) => f.corrected_value !== null)).toEqual([
      { field_key: 'neededBy', flagged: false, corrected_value: '18 Nov 2026', corrected_by: app.userIds.rajesh },
    ]);
    const entries = await app.pool.query(
      `select actor_name, actor_role, entity_type, before_value, after_value from audit_entries
        where shop_id = $1 and entity_id = 'LD-2026-208' and kind = 'lead_confirmed'`,
      [app.shop.shopId],
    );
    expect(entries.rows).toEqual([
      {
        actor_name: 'Rajesh Verma',
        actor_role: 'staff',
        entity_type: 'lead',
        before_value: { state: 'needs_glance', neededBy: '2026-11-20', takenBy: null },
        after_value: { state: 'opened', neededBy: '2026-11-18', takenBy: 'Rajesh Verma' },
      },
    ]);
    // The review read now shows the kept date, with nothing left to check.
    const after = (await app.call('readLead', { leadId: 'LD-2026-208' }, app.sessions.rajesh)).body.lead as {
      neededBy: string;
      fields: Array<{ key: string; value: string; check: string }>;
    };
    expect(after.neededBy).toBe('2026-11-18');
    expect(after.fields.find((f) => f.key === 'neededBy')).toMatchObject({ value: '18 Nov 2026', check: 'sure' });
    expect(after.fields.every((f) => f.check === 'sure')).toBe(true);
  });
  it('S9 AC2: a second keep answers "This lead has already been opened."', async () => {
    const lead = (await app.call('readLead', { leadId: 'LD-2026-208' }, app.sessions.deepak)).body.lead as { version: number };
    const res = await app.call(
      'confirmLead',
      { leadId: 'LD-2026-208', version: lead.version, customerName: 'Ramesh Sharma', neededBy: null, items: SHARMA_ITEMS },
      app.sessions.deepak,
    );
    expect(res).toEqual(refused('This lead has already been opened.'));
  });
});
describeDb('confirm lead (EP-29-S9, S14)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  /** A lead as the intake would leave it once read: Ramesh, two lines, two flagged fields. */
  const glanceLead = async (code: string, phone = '+91 98401 55504'): Promise<number> => {
    const id = await addLeadRow(h, { code, state: 'needs_glance' });
    await h.pool.query(
      `update leads set customer_name = 'Ramesh Sharma', phone = $3, needed_by = $4, confidence = 'unsure' where shop_id = $1 and id = $2`,
      [h.shop.shopId, id, phone, NOV_20],
    );
    await h.pool.query(
      `insert into lead_items (shop_id, lead_id, position, name, style, qty, approx_weight_units)
       values ($1, $2, 0, 'Temple Haram', 'Chettinad', 2, 800000), ($1, $2, 1, 'Kundan Choker', 'Kundan', 1, 415900)`,
      [h.shop.shopId, id],
    );
    await h.pool.query(
      `insert into lead_fields (shop_id, lead_id, position, field_key, label, value, flagged) values
         ($1, $2, 0, 'customer', 'Customer', 'Ramesh Sharma', false),
         ($1, $2, 1, 'phone', 'Phone', $3, false),
         ($1, $2, 2, 'items', 'Items', '2 × Temple Haram (Chettinad), 1 × Kundan Choker', false),
         ($1, $2, 3, 'weight', 'Weight of each haram', 'around 80 g', true),
         ($1, $2, 4, 'neededBy', 'Needed by', '20 Nov', true)`,
      [h.shop.shopId, id, phone],
    );
    return (await leadRow(h, code))?.version as number;
  };
  const keep = (leadId: string, version: number, over: Record<string, unknown> = {}) => ({
    leadId,
    version,
    customerName: 'Ramesh Sharma',
    phone: '+91 98401 55504',
    neededBy: '2026-11-20',
    items: SHARMA_ITEMS,
    ...over,
  });
  const corrections = async (code: string) =>
    (
      await h.pool.query(
        `select f.field_key, f.corrected_value from lead_fields f join leads l on l.id = f.lead_id
          where l.shop_id = $1 and l.code = $2 and f.corrected_value is not null order by f.position`,
        [h.shop.shopId, code],
      )
    ).rows;
  const timerStatus = async (code: string) =>
    (
      await h.pool.query<{ status: string }>(
        `select p.status from pending_jobs p join leads l on l.id::text = p.run_key
          where p.shop_id = $1 and p.job_name = 'lead-sla-breach' and l.code = $2`,
        [h.shop.shopId, code],
      )
    ).rows[0]?.status;
  it('S14 AC2: the haram weight from 80 g to 78.5 g is stored as 785000 and audited 800000 -> 785000', async () => {
    const version = await glanceLead('LD-2026-701');
    const items = [{ ...SHARMA_ITEMS[0], approxWeightG: '78.5' }, SHARMA_ITEMS[1]];
    const res = await h.asStaff('confirmLead', keep('LD-2026-701', version, { neededBy: '2026-11-18', items }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await leadItems(h, 'LD-2026-701')).map((i) => [i.name, i.style, i.qty, Number(i.approx_weight_units)])).toEqual([
      ['Temple Haram', 'Chettinad', 2, 785000],
      ['Kundan Choker', 'Kundan', 1, 415900],
    ]);
    expect(await corrections('LD-2026-701')).toEqual([
      { field_key: 'items', corrected_value: '2 × Temple Haram (Chettinad), 1 × Kundan Choker (Kundan)' },
      { field_key: 'neededBy', corrected_value: '18 Nov 2026' },
    ]);
    const [entry] = await leadAudit(h, 'LD-2026-701');
    expect(entry).toMatchObject({ kind: 'lead_confirmed', actor_id: h.userId, actor_role: 'staff', entity_type: 'lead' });
    expect(entry.before_value).toEqual({
      state: 'needs_glance',
      neededBy: '2026-11-20',
      takenBy: null,
      items: [
        { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: 800000 },
        { name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: 415900 },
      ],
    });
    expect(entry.after_value).toEqual({
      state: 'opened',
      neededBy: '2026-11-18',
      takenBy: 'Rajesh Verma',
      items: [
        { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: 785000 },
        { name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: 415900 },
      ],
    });
    expect(await leadAlerts(h, 'LD-2026-701')).toEqual([expect.objectContaining({ entity_version: version + 1 })]);
  });
  it('G7: a changed phone held by a customer links that customer; the name and phone are audited as "changed" only', async () => {
    const nair = await addCustomer(h, { name: 'Mrs Nair', phone: '+919840155505' });
    const version = await glanceLead('LD-2026-702');
    const res = await h.asStaff('confirmLead', keep('LD-2026-702', version, { customerName: 'Mrs Nair', phone: '+91 98401 55505' }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await leadRow(h, 'LD-2026-702')).toMatchObject({ customer_name: 'Mrs Nair', phone: '+91 98401 55505', customer_id: nair.id });
    expect(await corrections('LD-2026-702')).toEqual([
      { field_key: 'customer', corrected_value: 'Mrs Nair' },
      { field_key: 'phone', corrected_value: '+91 98401 55505' },
    ]);
    const [entry] = await leadAudit(h, 'LD-2026-702');
    // The audit writer masks every phone key, so "changed" is stored as the mask; no digit is kept.
    expect(entry.after_value).toEqual({ state: 'opened', takenBy: 'Rajesh Verma', customerName: 'changed', phone: '+91 •••••' });
    expect(JSON.stringify(entry)).not.toContain('Nair');
    expect(JSON.stringify(entry)).not.toContain('55505');
  });
  it('G7: a phone changed to one nobody holds drops the old link', async () => {
    const ramesh = await addCustomer(h, { name: 'Ramesh Sharma', phone: '+919840155521' });
    await glanceLead('LD-2026-703', '+91 98401 55521');
    await h.pool.query(`update leads set customer_id = $2 where shop_id = $1 and code = 'LD-2026-703'`, [h.shop.shopId, ramesh.id]);
    const version = (await leadRow(h, 'LD-2026-703'))?.version as number;
    const res = await h.asStaff('confirmLead', keep('LD-2026-703', version, { phone: '+91 90000 11122' }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await leadRow(h, 'LD-2026-703'))?.customer_id).toBeNull();
  });
  it('S9 AC2: a lead already opened is refused with "This lead has already been opened." and nothing changes', async () => {
    await addLeadRow(h, { code: 'LD-2026-704', state: 'opened' });
    const before = await leadRow(h, 'LD-2026-704');
    expect(await h.asStaff('confirmLead', keep('LD-2026-704', before?.version as number))).toEqual(refused('This lead has already been opened.'));
    expect(await leadRow(h, 'LD-2026-704')).toEqual(before);
    expect(await leadAudit(h, 'LD-2026-704')).toEqual([]);
  });
  it('S9 AC3, S14 AC5: no name, no item, an unnamed line or a date that does not exist is refused; the lead stays and no entry is written', async () => {
    const version = await glanceLead('LD-2026-705');
    const before = await leadRow(h, 'LD-2026-705');
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ customerName: '   ' }, 'Add the customer name.'],
      [{ items: [] }, 'Add at least one item the customer wants.'],
      [{ items: [{ name: ' ', qty: 1 }] }, 'Say what each line is.'],
      [{ neededBy: '2026-02-30' }, 'The needed-by date is not a valid date.'],
      [{ neededBy: '20 Nov' }, 'The needed-by date is not a valid date.'],
    ];
    for (const [over, sentence] of cases) {
      expect(await h.asStaff('confirmLead', keep('LD-2026-705', version, over)), sentence).toEqual(refused(sentence));
    }
    expect(await leadRow(h, 'LD-2026-705')).toEqual(before);
    expect(await leadAudit(h, 'LD-2026-705')).toEqual([]);
    expect(await corrections('LD-2026-705')).toEqual([]);
  });
  it('a keep with a version someone else moved on is a conflict and changes nothing', async () => {
    const version = await glanceLead('LD-2026-706');
    const res = await h.asStaff('confirmLead', keep('LD-2026-706', version - 1));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('conflict');
    expect((await leadRow(h, 'LD-2026-706'))?.state).toBe('needs_glance');
  });
  it('S9 AC5: Rajesh and Deepak keep the same lead at once: one keeps it, the other is told, one entry, the timer runs on', async () => {
    const code = await intakeLead(h, { providerMessageId: 'wamid.C5', senderPhone: '919840155531' });
    const version = (await leadRow(h, code))?.version as number;
    const body = keep(code, version, { customerName: 'Unknown sender', phone: '+91 98401 55531', neededBy: null, items: [{ name: 'Temple Haram', qty: 2 }] });
    const results = await releaseTogether([() => h.asStaff('confirmLead', body), () => h.asDeepak('confirmLead', body)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(results.find((r) => r.status === 422)).toEqual(refused('This lead has already been opened.'));
    expect((await leadAudit(h, code)).filter((e) => e.kind === 'lead_confirmed')).toHaveLength(1);
    expect(await timerStatus(code)).toBe('pending');
    // The intake fields lose their flags; Customer and What they want were not typed differently.
    const fields = await h.pool.query(
      `select f.flagged from lead_fields f join leads l on l.id = f.lead_id where l.shop_id = $1 and l.code = $2`,
      [h.shop.shopId, code],
    );
    expect(fields.rows.map((f) => f.flagged)).toEqual([false, false]);
  });
  describe('permission', () => {
    it('a karigar is refused with forbidden before any check', async () => {
      const code = await intakeLead(h, { providerMessageId: 'wamid.C7', senderPhone: '919840155532' });
      expect(await h.call('confirmLead', keep(code, 1), { session: h.karigar })).toEqual(KARIGAR_REFUSED);
      expect((await leadRow(h, code))?.state).toBe('needs_glance');
    });
    it('an unknown lead is not_found', async () => {
      const res = await h.asStaff('confirmLead', keep('LD-2026-799', 1));
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('not_found');
    });
  });
});
