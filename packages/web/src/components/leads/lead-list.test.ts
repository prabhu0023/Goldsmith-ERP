import { describe, expect, it } from 'vitest';
import {
  agoShort,
  filterLeads,
  filteredEmptySentence,
  isLate,
  isNewLead,
  LEAD_VIEWS,
  metaLine,
  NEW_WITHIN_H,
  primaryLabel,
  rowChip,
  shopEmptySentence,
  SOURCE_VIEWS,
  urgentRow,
  viewEmptySentence,
  viewFiltersLoaded,
  viewLabel,
  viewTab,
} from './lead-list';
import type { LeadRow } from './lead-rows';
const NOW = Date.parse('2026-11-21T10:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MIN = 60_000;
const H = 3_600_000;
const LATE = { phase: 'late', leftH: 0, dueAt: 'x', label: '8 h limit passed · owner told' } as const;
const row = (over: Partial<LeadRow> = {}): LeadRow => ({
  leadId: 'LD-2026-207',
  title: 'Mrs Iyer · 1 × Temple Haram',
  source: 'whatsapp',
  state: 'needs_glance',
  confidence: 'clean',
  arrivedAt: ago(20 * MIN),
  takenByName: null,
  takenAt: null,
  ageLabel: 'arrived 20 min ago',
  sla: { phase: 'running', leftH: 6, dueAt: ago(-6 * H), label: 'within time · 6 h left' },
  version: 1,
  ...over,
});
describe('lead list', () => {
  it('marks a needs-a-glance lead as new only under three hours', () => {
    expect(NEW_WITHIN_H).toBe(3);
    expect(isNewLead(row(), NOW)).toBe(true);
    expect(isNewLead(row({ arrivedAt: ago(3 * H - 1) }), NOW)).toBe(true);
    expect(isNewLead(row({ arrivedAt: ago(3 * H) }), NOW)).toBe(false);
    expect(isNewLead(row({ arrivedAt: ago(-5 * MIN) }), NOW)).toBe(true);
    expect(isNewLead(row({ arrivedAt: null }), NOW)).toBe(false);
    expect(isNewLead(row({ state: 'opened' }), NOW)).toBe(false);
  });
  it('reads the age short', () => {
    expect(agoShort(ago(30_000), NOW)).toBe('just now');
    expect(agoShort(ago(-10 * MIN), NOW)).toBe('just now');
    expect(agoShort(ago(MIN), NOW)).toBe('1 min ago');
    expect(agoShort(ago(59 * MIN + 59_000), NOW)).toBe('59 min ago');
    expect(agoShort(ago(H), NOW)).toBe('1 h ago');
    expect(agoShort(ago(23 * H + 59 * MIN), NOW)).toBe('23 h ago');
    expect(agoShort(ago(24 * H), NOW)).toBe('1 d ago');
    expect(agoShort(ago(73 * H), NOW)).toBe('3 d ago');
    expect(agoShort(null, NOW)).toBe('');
  });
  it('late means the SLA phase is late; urgent adds the leads that still need a glance', () => {
    expect(isLate(row({ sla: LATE }))).toBe(true);
    expect(isLate(row())).toBe(false);
    expect(isLate(row({ sla: null }))).toBe(false);
    expect(urgentRow(row({ state: 'opened', sla: LATE }))).toBe(true);
    expect(urgentRow(row())).toBe(true);
    expect(urgentRow(row({ state: 'being_worked', sla: null }))).toBe(false);
  });
  it('gives each row one label, red ones first', () => {
    const chip = (over: Partial<LeadRow>) => rowChip(row(over), NOW);
    expect(chip({ confidence: 'unreadable', sla: LATE })).toEqual({ tone: 'stop', label: 'Please check' });
    expect(chip({ confidence: 'unsure', sla: LATE })).toEqual({ tone: 'stop', label: 'Late' });
    expect(chip({ state: 'being_worked', sla: LATE })).toEqual({ tone: 'stop', label: 'Late' });
    expect(chip({ confidence: 'unsure' })).toEqual({ tone: 'wait', label: 'Check fields' });
    expect(chip({})).toEqual({ tone: 'wait', label: 'New' });
    expect(chip({ arrivedAt: ago(5 * H) })).toEqual({ tone: 'wait', label: 'Needs a look' });
    expect(chip({ state: 'opened' })).toEqual({ tone: 'wait', label: 'Opened' });
    expect(chip({ state: 'being_worked' })).toEqual({ tone: 'live', label: 'Being worked' });
    expect(chip({ state: 'converted' })).toEqual({ tone: 'closed', label: 'Done' });
    expect(chip({ state: 'lost' })).toEqual({ tone: 'closed', label: 'Lost' });
  });
  it('gives the button one word', () => {
    expect(primaryLabel(row({ confidence: 'unreadable' }))).toBe('Read');
    expect(primaryLabel(row({ confidence: 'unsure' }))).toBe('Check');
    expect(primaryLabel(row())).toBe('Open');
    expect(primaryLabel(row({ state: 'opened' }))).toBe('Open');
    expect(primaryLabel(row({ state: 'being_worked' }))).toBe('Open');
    expect(primaryLabel(row({ state: 'converted' }))).toBe('View');
    expect(primaryLabel(row({ state: 'lost' }))).toBe('View');
  });
  it('the line under the title says how old, where from, and who took it', () => {
    expect(metaLine(row(), NOW)).toBe('20 min ago · WhatsApp');
    expect(metaLine(row({ source: 'counter', state: 'being_worked', takenByName: 'Rajesh Verma' }), NOW)).toBe('20 min ago · Counter · Rajesh');
    expect(metaLine(row({ source: 'email', state: 'converted', takenByName: 'Rajesh Verma' }), NOW)).toBe('20 min ago · Email');
    expect(metaLine(row({ arrivedAt: null }), NOW)).toBe('WhatsApp');
  });
  describe('the Show drop-down', () => {
    it('lists the choices, All leads first', () => {
      expect(LEAD_VIEWS.map((v) => v.label)).toEqual(['All leads', 'Needs me now', 'Late', 'Being worked', 'Done']);
      expect(SOURCE_VIEWS.map((v) => v.label)).toEqual(['From WhatsApp', 'From email', 'At the counter']);
    });
    it('reads the server tab for the two it matches, else every lead', () => {
      expect(viewTab('glance')).toBe('glance');
      expect(viewTab('worked')).toBe('worked');
      for (const v of ['all', 'late', 'done', 'whatsapp', 'email', 'counter'] as const) expect(viewTab(v)).toBe('all');
      expect(viewFiltersLoaded('all')).toBe(false);
      expect(viewFiltersLoaded('glance')).toBe(false);
      expect(viewFiltersLoaded('late')).toBe(true);
      expect(viewFiltersLoaded('email')).toBe(true);
    });
    it('carries the server counts; Done is the rest; no count where the server has none', () => {
      const c = { glance: 3, worked: 4, all: 11 };
      expect(viewLabel('all', c)).toBe('All leads (11)');
      expect(viewLabel('glance', c)).toBe('Needs me now (3)');
      expect(viewLabel('worked', c)).toBe('Being worked (4)');
      expect(viewLabel('done', c)).toBe('Done (4)');
      expect(viewLabel('late', c)).toBe('Late');
      expect(viewLabel('counter', c)).toBe('At the counter');
      expect(viewLabel('all', undefined)).toBe('All leads');
    });
  });
  describe('filterLeads', () => {
    const rows = [
      row({ leadId: 'LD-2026-207', title: 'Mrs Iyer · 1 × Temple Haram' }),
      row({ leadId: 'LD-2026-208', title: 'Rao Jewellers · bangles', source: 'email', sla: LATE }),
      row({ leadId: 'LD-2026-209', title: 'Walk-in · ring', source: 'counter', state: 'converted', sla: null }),
      row({ leadId: 'LD-2026-210', title: 'Lost one', state: 'lost', sla: null }),
    ];
    const ids = (query: string, view: Parameters<typeof filterLeads>[1]['view']) => filterLeads(rows, { query, view }).map((r) => r.leadId);
    it('matches title and lead number without regard to case', () => {
      expect(ids('iyer', 'all')).toEqual(['LD-2026-207']);
      expect(ids('  TEMPLE  ', 'all')).toEqual(['LD-2026-207']);
      expect(ids('ld-2026-208', 'all')).toEqual(['LD-2026-208']);
      expect(ids('209', 'all')).toEqual(['LD-2026-209']);
    });
    it('an empty or blank query keeps every row in order', () => {
      expect(filterLeads(rows, { query: '', view: 'all' })).toEqual(rows);
      expect(filterLeads(rows, { query: '   ', view: 'all' })).toEqual(rows);
    });
    it('picks rows for Late, Done and each source, and combines with the query', () => {
      expect(ids('', 'late')).toEqual(['LD-2026-208']);
      expect(ids('', 'done')).toEqual(['LD-2026-209', 'LD-2026-210']);
      expect(ids('', 'email')).toEqual(['LD-2026-208']);
      expect(ids('', 'whatsapp')).toEqual(['LD-2026-207', 'LD-2026-210']);
      expect(ids('ring', 'email')).toEqual([]);
      expect(ids('ring', 'counter')).toEqual(['LD-2026-209']);
    });
    it('leaves the server-read lists as they came', () => {
      expect(ids('', 'glance')).toHaveLength(4);
      expect(ids('', 'worked')).toHaveLength(4);
    });
  });
  it('holds the empty-state sentences', () => {
    expect(filteredEmptySentence).toBe('No leads match your search.');
    expect(shopEmptySentence).toBe('No leads yet. Messages that arrive by WhatsApp or email appear here.');
    expect(viewEmptySentence('glance')).toBe('Nothing needs you now. Every lead has been looked at.');
    expect(viewEmptySentence('late')).toBe('No leads here.');
  });
});
