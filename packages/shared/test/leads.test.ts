/** The shared lead rules (EP-28-S2, S3, S7, S8, S10, S11) and the lead operations' contract. */
import { describe, expect, it } from 'vitest';
import {
  assertCanStartWorking,
  assertLeadDraft,
  contract,
  DomainError,
  HOUR,
  LEAD_MESSAGES,
  LEAD_TABS,
  leadAlertPayload,
  type LeadState,
  leadCodeYear,
  leadSla,
  leadTitle,
  MIN,
  shopDateTime,
  statesOfTab,
} from '../src/index.js';
const SETTINGS = { leadSlaHours: 8, leadSlaCounting: 'clock_hours' } as const;
const NOW = Date.parse('2026-11-21T10:00:00Z');
describe('leadSla (EP-28-S8)', () => {
  it('AC1: a lead just created with an 8-hour limit is running with 8 h left', () => {
    expect(leadSla({ arrivedAt: NOW, state: 'opened' }, NOW, SETTINGS)).toEqual({
      phase: 'running',
      elapsedH: 0,
      leftH: 8,
      dueAt: NOW + 8 * HOUR,
      label: 'within time · 8 h left',
    });
  });
  it('AC2: 2 hours in it reads 6 h left; 7 h 20 min in it reads 1 h left', () => {
    expect(leadSla({ arrivedAt: NOW - 2 * HOUR, state: 'needs_glance' }, NOW, SETTINGS).label).toBe('within time · 6 h left');
    const late = leadSla({ arrivedAt: NOW - 7 * HOUR - 20 * MIN, state: 'needs_glance' }, NOW, SETTINGS);
    expect(late).toMatchObject({ phase: 'running', leftH: 1, label: 'within time · 1 h left' });
  });
  it('AC3: a needs_glance or opened lead past its due time is late', () => {
    for (const state of ['needs_glance', 'opened'] as const) {
      expect(leadSla({ arrivedAt: NOW - 8 * HOUR, state }, NOW, SETTINGS)).toMatchObject({
        phase: 'late',
        leftH: 0,
        label: '8 h limit passed · owner told',
      });
    }
  });
  it.each<LeadState>(['being_worked', 'converted', 'lost'])('AC4: a %s lead is met at any time, with no late label', (state) => {
    for (const arrivedAt of [NOW, NOW - 30 * HOUR]) {
      const sla = leadSla({ arrivedAt, state }, NOW, SETTINGS);
      expect(sla.phase).toBe('met');
      expect(sla.label).not.toContain('limit passed');
    }
    expect(leadSla({ arrivedAt: NOW, state }, NOW, SETTINGS).label).toBe(state === 'being_worked' ? 'being worked' : 'closed');
  });
  it('AC5 (clock hours, A2): a lead from Monday 18:00 IST is due on Tuesday 02:00 IST', () => {
    // 2026-11-23 is a Monday.
    const monday = shopDateTime('2026-11-23', 18, 0);
    expect(leadSla({ arrivedAt: monday, state: 'opened' }, monday, SETTINGS).dueAt).toBe(shopDateTime('2026-11-24', 2, 0));
  });
  it('uses the current setting, so a raised limit moves the due time', () => {
    const sla = leadSla({ arrivedAt: NOW - 7 * HOUR, state: 'opened' }, NOW, { ...SETTINGS, leadSlaHours: 10 });
    expect(sla).toMatchObject({ phase: 'running', leftH: 3, dueAt: NOW + 3 * HOUR });
  });
});
describe('lead drafts (EP-28-S2, S3)', () => {
  const item = { name: 'Polki Choker' };
  it('accepts a name and one named line', () => {
    expect(() => assertLeadDraft({ customerName: 'Mrs Nair', items: [item] })).not.toThrow();
  });
  it('S2 AC2: an empty or blank name is refused with its sentence', () => {
    for (const customerName of ['', '   ']) {
      expect(() => assertLeadDraft({ customerName, items: [item] })).toThrow(new DomainError('Add the customer name.'));
    }
  });
  it('S2 AC3: no line is refused with its sentence', () => {
    expect(() => assertLeadDraft({ customerName: 'Mrs Nair', items: [] })).toThrow('Add at least one item.');
  });
  it('S3 AC2: a line with no name is refused with its sentence', () => {
    expect(() => assertLeadDraft({ customerName: 'Mrs Nair', items: [item, { name: ' ' }] })).toThrow('Say what each line is.');
  });
  it('S3 AC5: the title lists each line as quantity × name', () => {
    expect(
      leadTitle('Mrs Nair', [
        { name: 'Temple Haram', qty: 2 },
        { name: 'Kundan Choker', qty: 1 },
      ]),
    ).toBe('Mrs Nair · 2 × Temple Haram, 1 × Kundan Choker');
    expect(leadTitle('Mrs Nair', [{ name: 'Polki Choker', qty: 1 }])).toBe('Mrs Nair · 1 × Polki Choker');
  });
});
describe('lead.alert payload (EP-28-S13)', () => {
  it('carries state, source and SLA phase, and phase arrived only for a new lead', () => {
    expect(leadAlertPayload({ state: 'opened', source: 'counter', arrived: true })).toEqual({
      phase: 'arrived',
      state: 'opened',
      source: 'counter',
      slaPhase: 'running',
    });
    expect(leadAlertPayload({ state: 'being_worked', source: 'whatsapp' })).toEqual({ state: 'being_worked', source: 'whatsapp', slaPhase: 'met' });
    expect(leadAlertPayload({ state: 'needs_glance', source: 'email', slaPhase: 'late' })).toEqual({
      state: 'needs_glance',
      source: 'email',
      slaPhase: 'late',
    });
  });
});
describe('lead states', () => {
  it('S10 AC2: a needs_glance lead cannot be started', () => {
    expect(() => assertCanStartWorking('needs_glance')).toThrow('Check and keep this lead first.');
    for (const state of ['opened', 'being_worked', 'converted', 'lost'] as const) {
      expect(() => assertCanStartWorking(state)).not.toThrow();
    }
  });
  it('S7: the tabs hold needs_glance, opened and being_worked, and every state', () => {
    expect([...LEAD_TABS]).toEqual(['glance', 'worked', 'all']);
    expect(statesOfTab('glance')).toEqual(['needs_glance']);
    expect(statesOfTab('worked')).toEqual(['opened', 'being_worked']);
    expect(statesOfTab('all')).toEqual(['needs_glance', 'opened', 'being_worked', 'converted', 'lost']);
  });
  it('S11 AC3: the proposed lost-reason sentence', () => {
    expect(LEAD_MESSAGES.reasonRequired).toBe('Say why the lead was lost.');
  });
  it('S2: the code year is the Asia/Kolkata year', () => {
    expect(leadCodeYear(Date.parse('2026-12-31T20:00:00Z'))).toBe(2027);
    expect(leadCodeYear(Date.parse('2026-12-31T18:00:00Z'))).toBe(2026);
  });
});
describe('lead contract (EP-28)', () => {
  it('createLead strips the fields the server sets and parses weights to units', () => {
    const parsed = contract.createLead.input.parse({
      customerName: 'Mrs Nair',
      items: [{ name: 'Polki Choker', style: 'Polki', qty: 1, approxWeightG: '45.5' }, { name: 'Ring', qty: 1 }],
      customerId: 'CU-001',
      state: 'converted',
      source: 'whatsapp',
      takenBy: 'someone',
      arrivedAt: '2020-01-01T00:00:00Z',
    });
    expect(parsed).toEqual({
      customerName: 'Mrs Nair',
      items: [{ name: 'Polki Choker', style: 'Polki', qty: 1, approxWeightG: 455000 }, { name: 'Ring', qty: 1 }],
    });
  });
  it('S3 AC3, AC4: refuses a quantity of 0, -1 or 1.5 and a weight with five decimals or a minus', () => {
    const line = (over: Record<string, unknown>) =>
      contract.createLead.input.safeParse({ customerName: 'A', items: [{ name: 'Ring', qty: 1, ...over }] });
    for (const qty of [0, -1, 1.5]) expect(line({ qty }).error?.issues[0]?.path).toEqual(['items', 0, 'qty']);
    for (const approxWeightG of ['45.12345', '-1']) {
      expect(line({ approxWeightG }).error?.issues[0]?.path).toEqual(['items', 0, 'approxWeightG']);
    }
  });
  it('S4: takes at most five attachment file ids', () => {
    const files = (n: number) =>
      contract.createLead.input.safeParse({ customerName: 'A', items: [], attachmentFileIds: Array.from({ length: n }, (_, i) => `F-${i}`) });
    expect(files(5).success).toBe(true);
    expect(files(6).success).toBe(false);
  });
  it('S7: listLeads takes only the three tabs', () => {
    expect(contract.listLeads.input.safeParse({ tab: 'glance' }).success).toBe(true);
    expect(contract.listLeads.input.safeParse({ tab: 'late' }).success).toBe(false);
    expect(contract.listLeads.input.safeParse({}).success).toBe(false);
  });
});
