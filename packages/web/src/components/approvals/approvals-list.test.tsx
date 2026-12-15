import { describe, expect, it } from 'vitest';
import { defineQuery } from '../../query/query-client';
import { renderAs } from '../../test-support/render-as';
import { screenFor } from '../registry';
import { approvalListInput } from './approval-queries';
import { cacheWith, page, row } from './approval-test-support';
import { ApprovalsList, emptyLine } from './ApprovalsList';
const openDef = defineQuery({ op: 'listApprovals', input: approvalListInput('open') });
/** The markup of the row holding `code`. */
const rowOf = (html: string, code: string): string => {
  const at = html.indexOf(code);
  return at < 0 ? '' : html.slice(html.lastIndexOf('<li', at), html.indexOf('</li>', at));
};
describe('On approval list', () => {
  it('opens the wired screen', () => {
    expect(screenFor('on-approval')).toBe(ApprovalsList);
    expect(screenFor('approval-new').name).toBe('ApprovalNew');
    expect(screenFor('approval-memo').name).toBe('ApprovalMemo');
    expect(screenFor('approval-print').name).toBe('ApprovalPrint');
  });
  it('shows the header button, the chips and one row per memo with customer, settled/total, net g, due date and status', async () => {
    const { queries } = await cacheWith([
      {
        def: openDef,
        answer: page([
          row('APR-2026-001', { settledCount: 1, pieceCount: 3, state: 'partly_settled', label: 'Partly settled · 7 days left' }),
          row('APR-2026-002', { pieceCount: 2, netG: '54.1900', label: 'Out · 3 days left', dueDate: '2026-10-04' }),
        ]),
      },
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <ApprovalsList />, { queries });
    expect(html).toContain('On approval');
    expect(html).toContain('Send jewellery on approval');
    expect(html).toContain('>Open<');
    expect(html).toContain('>Closed<');
    const first = rowOf(html, 'APR-2026-001');
    for (const text of ['Meera Nair', '1/3 pieces', '120.5000 g', '8 Oct 2026', 'Partly settled · 7 days left']) expect(first).toContain(text);
    const second = rowOf(html, 'APR-2026-002');
    for (const text of ['0/2 pieces', '54.1900 g', '4 Oct 2026', 'Out · 3 days left']) expect(second).toContain(text);
    expect(html).not.toMatch(/₹|INR|Amount/);
  });
  it('an overdue memo shows its label in red and bold', async () => {
    const { queries } = await cacheWith([
      { def: openDef, answer: page([row('APR-2026-003', { state: 'overdue', label: 'OVERDUE · 2 days over', daysLeft: -2 }), row('APR-2026-004')]) },
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <ApprovalsList />, { queries });
    expect(rowOf(html, 'APR-2026-003')).toMatch(/class="[^"]*font-bold text-stop[^"]*">OVERDUE · 2 days over</);
    expect(rowOf(html, 'APR-2026-004')).not.toContain('text-stop');
  });
  it('a memo with a held piece shows the "Weight differs · 1" chip, and one without shows none', async () => {
    const { queries } = await cacheWith([{ def: openDef, answer: page([row('APR-2026-005', { heldCount: 1 }), row('APR-2026-006')]) }]);
    const html = renderAs('Sanjay Seth', 'owner', <ApprovalsList />, { queries });
    expect(rowOf(html, 'APR-2026-005')).toContain('Weight differs · 1');
    expect(rowOf(html, 'APR-2026-006')).not.toContain('Weight differs');
  });
  it('no open memo shows the empty sentence', async () => {
    const { queries } = await cacheWith([{ def: openDef, answer: page([]) }]);
    const html = renderAs('Rajesh Verma', 'staff', <ApprovalsList />, { queries });
    expect(html).toContain(emptyLine('open'));
    expect(html).toContain('Nothing is out on approval.');
  });
});
