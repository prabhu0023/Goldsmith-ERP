import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { renderAs } from '../../test-support/render-as';
import { approvalQuery } from './approval-queries';
import { cacheWith, line, record } from './approval-test-support';
import { ApprovalPrint } from './ApprovalPrint';
import { MEMO_TERMS, MemoPage, MemoPrintSheet, memoPrintCss } from './MemoSheet';
const TERMS = 'Goods given on approval only. Not a sale. To be returned in the same condition and weight by the due date.';
const withHuid = record({ leadId: 'LD-2026-208', lines: [line(1, { huid: '9X82K1' }), line(2, { tagNo: 'TAG-9040' })] });
describe('approval memo print page', () => {
  it('the sheet holds every field, in order', () => {
    const html = renderToStaticMarkup(<MemoPage memo={withHuid} />);
    const order = ['Jai Gulab Dev', '12 Sarafa Bazaar, Indore', 'GSTIN: 23ABCDE1234F1Z5', 'Approval memo', 'APR-2026-001', '1 Oct 2026', 'Meera Nair', '9876500011', '8 Oct 2026', 'LD-2026-208', TERMS, 'Customer signature', 'Issued by (staff)'];
    let at = -1;
    for (const text of order) {
      const next = html.indexOf(text);
      expect(next, text).toBeGreaterThan(at);
      at = next;
    }
    for (const head of ['>#<', '>Tag<', '>Item<', '>Purity<', '>Gross g<', '>Stone g<', '>Net g<']) expect(html).toContain(head);
    expect(html).toContain('Total · 2 pieces');
    expect(html).toContain('61.8500');
    expect(html).toContain('54.1900');
    expect(html).toContain('Rajesh Verma');
    expect(html).toContain('HUID 9X82K1');
    expect(html.match(/HUID/g)).toHaveLength(1);
    expect(html).not.toMatch(/₹|INR|Amount|Price/);
  });
  it('the terms sentence is exact', () => {
    expect(MEMO_TERMS).toBe(TERMS);
  });
  it('leaves out the lines the data does not have: shop address, GSTIN, customer phone, lead', () => {
    const html = renderToStaticMarkup(
      <MemoPage memo={record({ shop: { name: 'Jai Gulab Dev', address: null, gstin: null }, customer: { id: 'CU-001', name: 'Meera Nair', phone: null } })} />,
    );
    expect(html).not.toContain('GSTIN');
    expect(html).not.toContain('Phone');
    expect(html).not.toContain('Lead:');
    expect(html).not.toContain('HUID');
    expect(html).toContain('Jai Gulab Dev');
  });
  it('the A5 choice changes the @page size and the sheet hides the rest of the app when printing', () => {
    expect(memoPrintCss('A4')).toContain('@page { size: A4; margin: 12mm; }');
    expect(memoPrintCss('A5')).toContain('@page { size: A5; margin: 12mm; }');
    expect(memoPrintCss('A5')).not.toContain('size: A4');
    expect(memoPrintCss('A4')).toContain('body > *:not(.memo-print-root) { display: none !important; }');
    const sheet = renderToStaticMarkup(<MemoPrintSheet memo={record()} paper="A5" />);
    expect(sheet).toContain('memo-print-root');
    expect(sheet).toContain('size: A5');
  });
  it('the screen has a preview, a Print button and the paper toggle, and makes no call', async () => {
    const { queries, fake } = await cacheWith([{ def: approvalQuery('APR-2026-001'), answer: { ok: true, approval: record() } }]);
    const before = fake.calls.length;
    const html = renderAs('Rajesh Verma', 'staff', <ApprovalPrint initialApprovalId="APR-2026-001" />, { queries });
    expect(html).toContain('>Print<');
    expect(html).toContain('>A4<');
    expect(html).toContain('>A5<');
    expect(html).toContain('Approval memo');
    expect(html).not.toContain('memo-print-root');
    expect(fake.calls.length).toBe(before);
  });
});
