import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { renderAs } from '../../test-support/render-as';
import { cacheWith } from '../approvals/approval-test-support';
import { estimateQuery } from './estimate-queries';
import { APPROVED, record } from './estimate-test-support';
import { EstimatePage, EstimatePrint, EstimatePrintSheet } from './EstimatePrint';
describe('estimate print page', () => {
  it('the sheet holds the shop, the IDs, the customer, the table, the totals and the signature lines', () => {
    const html = renderToStaticMarkup(<EstimatePage estimate={record({ ...APPROVED })} shopName="Jai Gulab Dev" />);
    const order = ['Jai Gulab Dev', 'Touch estimate', 'EST-2026-001', '1 Oct 2026', 'Meera Nair', '9876500011', 'EA-2026-001', 'SI NO', 'Total fine gold', 'HM pcs 1 x 25', 'Customer signature', 'Made by (staff)'];
    let at = -1;
    for (const text of order) {
      const next = html.indexOf(text);
      expect(next, text).toBeGreaterThan(at);
      at = next;
    }
    for (const text of ['CALC', 'PURE', 'ST AMT', 'rupees', '70.1118', '5360.00', '120.2236', 'Pearl 3.0000 g, Ruby 1.1800 g', 'no add-on set']) expect(html).toContain(text);
    expect(html).not.toMatch(/₹|INR|Rs\b/);
  });
  it('a pending estimate prints without an approval line', () => {
    const html = renderToStaticMarkup(<EstimatePage estimate={record()} shopName="Jai Gulab Dev" />);
    expect(html).not.toContain('Approval:');
  });
  it('the print sheet carries the chosen paper and hides the rest of the app', () => {
    const sheet = renderToStaticMarkup(<EstimatePrintSheet estimate={record()} shopName="Jai Gulab Dev" paper="A5" />);
    expect(sheet).toContain('memo-print-root');
    expect(sheet).toContain('size: A5');
  });
  it('the screen has a preview, a Print button and the paper toggle, and makes no call', async () => {
    const { queries, fake } = await cacheWith([{ def: estimateQuery('EST-2026-001'), answer: { ok: true, estimate: record() } }]);
    const before = fake.calls.length;
    const html = renderAs('Rajesh Verma', 'staff', <EstimatePrint initialEstimateId="EST-2026-001" />, { queries });
    expect(html).toContain('>Print<');
    expect(html).toContain('>A4<');
    expect(html).toContain('>A5<');
    expect(html).toContain('Touch estimate');
    expect(html).not.toContain('memo-print-root');
    expect(fake.calls.length).toBe(before);
  });
});
