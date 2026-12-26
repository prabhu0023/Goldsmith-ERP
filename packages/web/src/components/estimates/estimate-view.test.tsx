import { describe, expect, it } from 'vitest';
import { renderAs } from '../../test-support/render-as';
import { cacheWith } from '../approvals/approval-test-support';
import { estimateQuery, hallmarkWords, mayApprove, stoneWords } from './estimate-queries';
import { APPROVED, record } from './estimate-test-support';
import { EstimateView } from './EstimateView';
const read = (estimate = record()) => [{ def: estimateQuery('EST-2026-001'), answer: { ok: true, estimate } }];
describe('estimate view', () => {
  it('shows the sheet columns, the stone types with weights, the totals and the hallmark line', async () => {
    const { queries } = await cacheWith(read());
    const html = renderAs('Deepak Rao', 'staff', <EstimateView initialEstimateId="EST-2026-001" />, { queries });
    for (const head of ['SI NO', '>Tag<', '>Product<', 'G.WT', '>Stones<', 'NET WT', 'CALC', 'PURE', 'ST AMT', '>HUID<']) expect(html).toContain(head);
    for (const text of ['Antique Kundan Choker', 'Pearl 3.0000 g, Ruby 1.1800 g', '70.8200', '99', '70.1118', '5360.00', '9X82K1', 'rupees']) expect(html).toContain(text);
    for (const text of ['Total fine gold', '120.2236 g', 'Stone amount (rupees)', 'HM pcs 1 x 25']) expect(html).toContain(text);
    expect(html).not.toMatch(/₹|INR|Rs\b/);
  });
  it('a line with no add-on figure carries the flag and a line with one does not', async () => {
    const { queries } = await cacheWith(read());
    const html = renderAs('Deepak Rao', 'staff', <EstimateView initialEstimateId="EST-2026-001" />, { queries });
    expect(html.match(/no add-on set/g)).toHaveLength(1);
  });
  it('the creator sees no Approve button and the sentence; another staff member sees the button', async () => {
    const { queries } = await cacheWith(read());
    const own = renderAs('Rajesh Verma', 'staff', <EstimateView initialEstimateId="EST-2026-001" />, { queries });
    expect(own).not.toContain('Approve this estimate');
    expect(own).toContain('Someone else has to approve this estimate.');
    const other = renderAs('Deepak Rao', 'staff', <EstimateView initialEstimateId="EST-2026-001" />, { queries });
    expect(other).toContain('Approve this estimate');
    expect(other).not.toContain('Someone else has to approve');
    expect(renderAs('Sanjay Seth', 'owner', <EstimateView initialEstimateId="EST-2026-001" />, { queries })).toContain('Approve this estimate');
  });
  it('an approved estimate shows the estimate ID and the approval ID and no Approve button', async () => {
    const { queries } = await cacheWith(read(record({ ...APPROVED })));
    const html = renderAs('Deepak Rao', 'staff', <EstimateView initialEstimateId="EST-2026-001" />, { queries });
    expect(html).toContain('Estimate ID');
    expect(html).toContain('EST-2026-001');
    expect(html).toContain('EA-2026-001');
    expect(html).toContain('Deepak Rao');
    expect(html).not.toContain('Approve this estimate');
  });
  it('a sold estimate names its stock-out and invoice', async () => {
    const { queries } = await cacheWith(read(record({ ...APPROVED, status: 'sold', stockOut: { id: 'SO-110', invoiceNo: 'INV-2026-0900' } })));
    const html = renderAs('Deepak Rao', 'staff', <EstimateView initialEstimateId="EST-2026-001" />, { queries });
    expect(html).toContain('SO-110');
    expect(html).toContain('INV-2026-0900');
    expect(html).not.toContain('Approve this estimate');
  });
  it('the helpers: who may approve, stone words, hallmark words', () => {
    expect(mayApprove({ status: 'pending', createdByName: 'A' }, 'B')).toBe(true);
    expect(mayApprove({ status: 'pending', createdByName: 'A' }, 'A')).toBe(false);
    expect(mayApprove({ status: 'approved', createdByName: 'A' }, 'B')).toBe(false);
    expect(stoneWords([])).toBe('–');
    expect(hallmarkWords(3)).toBe('HM pcs 3 x 25');
  });
});
