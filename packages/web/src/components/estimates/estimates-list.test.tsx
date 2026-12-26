import { describe, expect, it } from 'vitest';
import { defineQuery } from '../../query/query-client';
import { renderAs } from '../../test-support/render-as';
import { cacheWith, page } from '../approvals/approval-test-support';
import { screenFor } from '../registry';
import { estimateListInput } from './estimate-queries';
import { CUSTOMER, row } from './estimate-test-support';
import { emptyLine, EstimatesList } from './EstimatesList';
const pendingDef = defineQuery({ op: 'listEstimates', input: estimateListInput('pending') });
/** The markup of the row holding `code`. */
const rowOf = (html: string, code: string): string => {
  const at = html.indexOf(code);
  return at < 0 ? '' : html.slice(html.lastIndexOf('<li', at), html.indexOf('</li>', at));
};
describe('Estimates list', () => {
  it('opens the wired screens', () => {
    expect(screenFor('estimates')).toBe(EstimatesList);
    expect(screenFor('estimate-new').name).toBe('EstimateNew');
    expect(screenFor('estimate-view').name).toBe('EstimateView');
    expect(screenFor('estimate-print').name).toBe('EstimatePrint');
  });
  it('shows the Pending, Approved and Sold chips, the make button and one row per estimate', async () => {
    const { queries } = await cacheWith([
      { def: pendingDef, answer: page([row('EST-2026-001'), row('EST-2026-002', { pieceCount: 1, fineGold: '70.1118', customer: { ...CUSTOMER, name: 'Ravi Shah' } })]) },
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <EstimatesList />, { queries });
    for (const text of ['>Pending<', '>Approved<', '>Sold<', '>Make an estimate<']) expect(html).toContain(text);
    const first = rowOf(html, 'EST-2026-001');
    for (const text of ['Meera Nair', 'by Rajesh Verma', '120.2236 g', '1 Oct 2026', 'Waiting for approval']) expect(first).toContain(text);
    expect(rowOf(html, 'EST-2026-002')).toContain('Ravi Shah');
    expect(html).not.toMatch(/₹|INR|Rs\b/);
  });
  it('the make button shows for the owner and for sales staff, not for staff outside the sales team', async () => {
    const { queries } = await cacheWith([{ def: pendingDef, answer: page([]) }]);
    expect(renderAs('Sanjay Seth', 'owner', <EstimatesList />, { queries })).toContain('>Make an estimate<');
    expect(renderAs('Rajesh Verma', 'staff', <EstimatesList />, { queries, teams: ['sales'] })).toContain('>Make an estimate<');
    expect(renderAs('Rajesh Verma', 'staff', <EstimatesList />, { queries, teams: ['finance'] })).not.toContain('>Make an estimate<');
  });
  it('an empty chip shows its sentence', async () => {
    const { queries } = await cacheWith([{ def: pendingDef, answer: page([]) }]);
    const html = renderAs('Rajesh Verma', 'staff', <EstimatesList />, { queries });
    expect(html).toContain(emptyLine('pending'));
  });
  it('each chip asks the server for its own status', () => {
    expect(estimateListInput('pending')).toEqual({ status: 'pending', pageSize: 25 });
    expect(estimateListInput('approved')).toEqual({ status: 'approved', pageSize: 25 });
    expect(estimateListInput('sold')).toEqual({ status: 'sold', pageSize: 25 });
    expect(emptyLine('sold')).toContain('sold');
  });
});
