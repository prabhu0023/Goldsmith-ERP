/** Create Lead by hand (EP-28-S2, S3, S5, S14 AC1 and AC4) through the production app. */
import { shopDateTime } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addCustomer, customerCount } from '../customers/customer-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { refused } from '../users/user-test-helpers.js';
import {
  KARIGAR_REFUSED,
  type LeadsHarness,
  leadAudit,
  leadCount,
  leadItems,
  leadRow,
  startLeadsHarness,
} from './lead-test-helpers.js';
describeDb('creating a lead by hand (EP-28-S2, S3, S5)', () => {
  let h: LeadsHarness;
  let nair: { id: string; code: string };
  beforeAll(async () => {
    h = await startLeadsHarness();
    nair = await addCustomer(h, { name: 'Mrs Nair', phone: '+919840155505', city: 'Chennai' });
  });
  afterAll(async () => {
    await h?.close();
  });
  const polki = { name: 'Polki Choker', style: 'Polki', qty: 1 };
  const create = (body: Record<string, unknown>, key?: string) =>
    h.asStaff('createLead', { customerName: 'Mrs Nair', items: [polki], ...body }, key);
  /** Expect the create to be refused and to have stored nothing. */
  const expectNothingStored = async (call: () => ReturnType<typeof create>) => {
    const leads = await leadCount(h);
    const entries = (await h.pool.query('select count(*)::int as n from audit_entries where shop_id = $1', [h.shop.shopId])).rows[0].n;
    const res = await call();
    expect(await leadCount(h)).toBe(leads);
    expect((await h.pool.query('select count(*)::int as n from audit_entries where shop_id = $1', [h.shop.shopId])).rows[0].n).toBe(entries);
    return res;
  };
  it('S2 AC1: Rajesh stores an opened counter lead taken by him at the server time, with the 8-hour clock', async () => {
    const res = await create({ phone: '+91 98401 55505' });
    expect(res).toEqual({ status: 200, body: { ok: true, id: expect.stringMatching(/^LD-2026-\d{3}$/) } });
    const code = res.body.id as string;
    expect(await leadRow(h, code)).toMatchObject({
      state: 'opened',
      source: 'counter',
      confidence: 'clean',
      title: 'Mrs Nair · 1 × Polki Choker',
      arrived_at: SERVER_NOW,
      customer_name: 'Mrs Nair',
      phone: '+91 98401 55505',
      message: null,
      taken_by: h.userId,
      taken_at: null,
      sla_limit_hours: 8,
      lost_reason: null,
    });
    const list = await h.asStaff('listLeads', { tab: 'worked' });
    expect(list.status).toBe(200);
    const row = (list.body.items as Array<Record<string, unknown>>).find((r) => r.leadId === code);
    expect(row).toMatchObject({
      source: 'counter',
      state: 'opened',
      ageLabel: 'taken just now by Rajesh',
      takenByName: 'Rajesh Verma',
      sla: { phase: 'running', leftH: 8, label: 'within time · 8 h left' },
    });
    // The breach timer is set at arrival plus 8 hours (EP-10-S5).
    const timer = await h.pool.query(
      `select status, due_at from pending_jobs where shop_id = $1 and job_name = 'lead-sla-breach' and run_key = $2`,
      [h.shop.shopId, (await leadRow(h, code))?.id],
    );
    expect(timer.rows).toEqual([{ status: 'pending', due_at: new Date(SERVER_NOW.getTime() + 8 * 3600_000) }]);
  });
  it('S2 AC2: an empty or blank name is refused with "Add the customer name." and nothing is stored', async () => {
    for (const customerName of ['', '   ']) {
      expect(await expectNothingStored(() => create({ customerName }))).toEqual(refused('Add the customer name.'));
    }
  });
  it('S2 AC3: no item line is refused with "Add at least one item." and nothing is stored', async () => {
    expect(await expectNothingStored(() => create({ items: [] }))).toEqual(refused('Add at least one item.'));
  });
  it('S2 AC4: an empty needed-by date is null; an impossible one is a validation error on neededBy', async () => {
    for (const neededBy of [undefined, null, '']) {
      const res = await create({ neededBy });
      expect((await leadRow(h, res.body.id as string))?.needed_by).toBeNull();
    }
    for (const neededBy of ['2026-02-30', '2026-13-01', '28/11/2026', 'soon']) {
      const res = await expectNothingStored(() => create({ neededBy }));
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', field: 'neededBy' });
    }
    const dated = await create({ neededBy: '2026-11-28' });
    expect((await leadRow(h, dated.body.id as string))?.needed_by).toEqual(new Date(shopDateTime('2026-11-28', 0, 0)));
    const read = await h.asStaff('readLead', { leadId: dated.body.id });
    expect((read.body.lead as { neededBy: string }).neededBy).toBe('2026-11-28');
  });
  it('S2 AC5: a retry with the same idempotency key stores one lead and answers its id', async () => {
    const before = await leadCount(h);
    const first = await create({}, 'lead-retry-1');
    const again = await create({}, 'lead-retry-1');
    expect(first.status).toBe(200);
    expect(again).toEqual(first);
    expect(await leadCount(h)).toBe(before + 1);
  });
  it('S2 rule: the client cannot set state, source, arrival, taker or customer', async () => {
    const res = await create({
      state: 'converted',
      source: 'whatsapp',
      arrivedAt: '2020-01-01T00:00:00Z',
      takenBy: h.ownerId,
      customerId: nair.code,
    });
    expect(res.status).toBe(200);
    expect(await leadRow(h, res.body.id as string)).toMatchObject({
      state: 'opened',
      source: 'counter',
      arrived_at: SERVER_NOW,
      taken_by: h.userId,
      customer_id: null,
    });
  });
  it('S3 AC1: two lines are stored in order with their weights in units and no route', async () => {
    const res = await create({
      items: [
        { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '80' },
        { name: 'Kundan Choker', style: 'Kundan', qty: 1 },
      ],
    });
    expect(await leadItems(h, res.body.id as string)).toEqual([
      { position: 0, name: 'Temple Haram', style: 'Chettinad', qty: 2, approx_weight_units: 800000, route_kind: null },
      { position: 1, name: 'Kundan Choker', style: 'Kundan', qty: 1, approx_weight_units: null, route_kind: null },
    ]);
  });
  it('S3 AC2: a line with no name is refused with "Say what each line is."', async () => {
    const res = await expectNothingStored(() => create({ items: [polki, { name: '  ', qty: 1 }] }));
    expect(res).toEqual(refused('Say what each line is.'));
  });
  it('S3 AC3: a quantity of 0, -1 or 1.5 is a validation error on that line and nothing is stored', async () => {
    for (const qty of [0, -1, 1.5]) {
      const res = await expectNothingStored(() => create({ items: [polki, { name: 'Ring', qty }] }));
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', field: 'items.1.qty' });
    }
  });
  it('S3 AC4: a weight with five decimals or below zero is refused; 45.5 is stored as 455000 and read as 45.5000', async () => {
    for (const approxWeightG of ['45.12345', '-1']) {
      const res = await expectNothingStored(() => create({ items: [{ ...polki, approxWeightG }] }));
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', field: 'items.0.approxWeightG' });
    }
    const res = await create({ items: [{ ...polki, approxWeightG: '45.5' }] });
    expect((await leadItems(h, res.body.id as string))[0].approx_weight_units).toBe(455000);
    const read = await h.asStaff('readLead', { leadId: res.body.id });
    expect((read.body.lead as { items: unknown[] }).items).toEqual([{ name: 'Polki Choker', style: 'Polki', qty: 1, approxWeightG: '45.5000' }]);
  });
  it('S3 AC5: opened later, each line shows name, style, quantity and weight to 4 decimals, and the title lists them', async () => {
    const res = await create({
      items: [
        { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '80' },
        { name: 'Kundan Choker', style: 'Kundan', qty: 1 },
      ],
    });
    const read = await h.asDeepak('readLead', { leadId: res.body.id });
    expect(read.status).toBe(200);
    expect(read.body.lead).toMatchObject({
      leadId: res.body.id,
      title: 'Mrs Nair · 2 × Temple Haram, 1 × Kundan Choker',
      items: [
        { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '80.0000' },
        { name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: null },
      ],
    });
  });
  it('S5 AC1: a phone Mrs Nair holds, however typed, links the lead to her', async () => {
    for (const phone of ['98401 55505', '+91 98401 55505', '9840155505']) {
      const res = await create({ phone });
      expect((await leadRow(h, res.body.id as string))?.customer_id).toBe(nair.id);
      const read = await h.asStaff('readLead', { leadId: res.body.id });
      expect((read.body.lead as { customerId: string }).customerId).toBe(nair.code);
    }
  });
  it('S5 AC2, AC3: a phone nobody holds or one under 10 digits saves the lead unlinked and adds no customer', async () => {
    const customers = await customerCount(h);
    for (const phone of ['+91 98451 20034', '98401 555']) {
      const res = await create({ phone });
      expect(res.status).toBe(200);
      expect((await leadRow(h, res.body.id as string))?.customer_id).toBeNull();
    }
    expect(await customerCount(h)).toBe(customers);
  });
  it("S5 AC4: a sent customerId whose phone does not match is ignored; the server's own match links", async () => {
    const other = await addCustomer(h, { name: 'Meera Iyer', phone: '+919884021107' });
    const res = await create({ phone: '98401 55505', customerId: other.code });
    expect((await leadRow(h, res.body.id as string))?.customer_id).toBe(nair.id);
  });
  it('S14 AC1: the lead_created entry holds actor, role, time, lead, source, state, item count and customer, no name or phone', async () => {
    const res = await create({ phone: '+91 98401 55505', note: 'Wants it by Diwali' });
    const code = res.body.id as string;
    const entries = await leadAudit(h, code);
    expect(entries).toEqual([
      {
        kind: 'lead_created',
        actor_id: h.userId,
        actor_name: 'Rajesh Verma',
        actor_role: 'staff',
        at: SERVER_NOW,
        entity_type: 'lead',
        entity_id: code,
        reason: null,
        before_value: null,
        after_value: {
          state: 'opened',
          source: 'counter',
          itemCount: 1,
          items: [{ name: 'Polki Choker', style: 'Polki', qty: 1, approxWeightG: null }],
          customerId: nair.code,
          attachmentFileIds: [],
        },
      },
    ]);
    const text = JSON.stringify(entries);
    for (const personal of ['Mrs Nair', '98401', 'Diwali']) expect(text).not.toContain(personal);
  });
  it('S14 AC4: a refused create rolls back: no lead, no audit entry, no live event', async () => {
    const events = async () =>
      (await h.pool.query(`select count(*)::int as n from outbox_events where shop_id = $1 and topic = 'lead.alert'`, [h.shop.shopId])).rows[0].n;
    const before = await events();
    await expectNothingStored(() => create({ attachmentFileIds: ['FILE-2026-99999'] }));
    expect(await events()).toBe(before);
  });
  it('a karigar is refused with forbidden and nothing is stored', async () => {
    const leads = await leadCount(h);
    const res = await h.call('createLead', { customerName: 'Mrs Nair', items: [polki] }, { session: h.karigar });
    expect(res).toEqual(KARIGAR_REFUSED);
    expect(await leadCount(h)).toBe(leads);
  });
  it('the owner may create a lead too', async () => {
    const res = await h.asOwner('createLead', { customerName: 'Walk-in', items: [polki] });
    expect(res.status).toBe(200);
    expect((await leadRow(h, res.body.id as string))?.taken_by).toBe(h.ownerId);
  });
});
