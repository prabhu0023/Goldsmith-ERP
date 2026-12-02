import { describe, expect, it } from 'vitest';
import { blankRow } from './ItemsEditor';
import { canMarkLost, emptyTabSentence, leadFormInput, leadRefusal, nameAfterMatch, phoneReadyForMatch, slaLine, tabLabel, weightLabel } from './lead-rows';
describe('lead rows', () => {
  it('tab labels carry the count once it is known', () => {
    expect(tabLabel('glance', { glance: 3, worked: 4, all: 11 })).toBe('Needs a glance · 3');
    expect(tabLabel('worked', { glance: 3, worked: 4, all: 11 })).toBe('Being worked · 4');
    expect(tabLabel('all', undefined)).toBe('All');
  });
  it('S7 AC5: only an empty "Needs a glance" says every lead has been looked at', () => {
    expect(emptyTabSentence('glance')).toBe('Nothing here. Every lead has been looked at.');
    expect(emptyTabSentence('worked')).toBe('No leads in this list.');
    expect(emptyTabSentence('all')).toBe('No leads in this list.');
  });
  it('the SLA label shows only while running or late', () => {
    const sla = (phase: 'running' | 'late' | 'met') => ({ sla: { phase, leftH: 1, dueAt: 'x', label: `L-${phase}` } });
    expect(slaLine(sla('running'))).toEqual({ label: 'L-running', late: false });
    expect(slaLine(sla('late'))).toEqual({ label: 'L-late', late: true });
    expect(slaLine(sla('met'))).toBeNull();
    expect(slaLine({ sla: null })).toBeNull();
  });
  it('weights are shown as the server string, never re-rounded', () => {
    expect(weightLabel('45.5000')).toBe('45.5000 g');
    expect(weightLabel(null)).toBe('');
  });
  it('mark lost is offered only on an open lead', () => {
    expect(['needs_glance', 'opened', 'being_worked'].every((s) => canMarkLost(s as never))).toBe(true);
    expect(canMarkLost('converted')).toBe(false);
    expect(canMarkLost('lost')).toBe(false);
  });
  it('the phone match waits for 10 digits and fills only an empty name', () => {
    expect(phoneReadyForMatch('98401 55505')).toBe(true);
    expect(phoneReadyForMatch('+91 98401')).toBe(false);
    expect(nameAfterMatch('', { name: 'Mrs Nair' })).toBe('Mrs Nair');
    expect(nameAfterMatch('Lakshmi', { name: 'Mrs Nair' })).toBe('Lakshmi');
    expect(nameAfterMatch('', null)).toBe('');
  });
  it('sends what was typed and keeps no client copy of the server rules', () => {
    const rows = [{ ...blankRow(), name: '', style: 'Kundan', qty: '0', weight: '45.12345' }];
    const { input } = leadFormInput({ customerName: '  ', phone: ' ', rows, note: ' ', neededBy: '2026-02-30' }, []);
    expect(input).toEqual({ customerName: '  ', items: [{ name: '', style: 'Kundan', qty: 0, approxWeightG: '45.12345' }], neededBy: '2026-02-30' });
  });
  it('a refusal without a known field is one sentence beside the button', () => {
    expect(leadRefusal(null, [])).toEqual({ rows: {} });
    expect(leadRefusal({ code: 'forbidden', message: 'No.' }, [])).toEqual({ rows: {}, notice: 'No.' });
    expect(leadRefusal({ code: 'validation', message: 'Bad.', field: 'items.3.qty' }, ['a'])).toEqual({ rows: {}, notice: 'Bad.' });
  });
});
