import { describe, expect, it } from 'vitest';
import { renderAs } from '../../test-support/render-as';
import { approvalQuery, gapWords, tagsToParam } from './approval-queries';
import { cacheWith, line, record } from './approval-test-support';
import { ApprovalMemo, lineWords, RETURN_WORDS } from './ApprovalMemo';
const memoDef = approvalQuery('APR-2026-001');
const screen = async (role: 'owner' | 'staff', approval = record()) => {
  const { queries } = await cacheWith([{ def: memoDef, answer: { ok: true, approval } }]);
  return renderAs(role === 'owner' ? 'Sanjay Seth' : 'Rajesh Verma', role, <ApprovalMemo initialApprovalId="APR-2026-001" />, { queries });
};
const HELD = record({
  lines: [line(1, { status: 'held', heldGapG: '-0.0500' }), line(2, { tagNo: 'TAG-9040', status: 'returned' })],
  state: 'partly_settled',
});
describe('approval memo', () => {
  it('shows the code, status, customer, due date, the pieces table with its totals strip and the buttons', async () => {
    const html = await screen('staff');
    for (const text of ['Memo APR-2026-001', 'Out · 7 days left', 'Meera Nair', '9876500011', '8 Oct 2026', 'No lead', 'Pieces', 'TAG-8841', 'Antique Kundan Choker', '22K', '61.8500 g', '54.1900 g', 'Print the memo', 'Sell the selected pieces']) {
      expect(html).toContain(text);
    }
    for (const head of ['>#<', '>Tag<', '>Item<', '>Purity<', '>Gross<', '>Stone<', '>Net<', '>Status<']) expect(html).toContain(head);
  });
  it('an out line has a sell checkbox and a Returned panel with a scale picker, a weight field with the tag weight, and the check button', async () => {
    const html = await screen('staff');
    expect(html).toContain('aria-label="Sell TAG-8841"');
    expect(html).toContain('Returned');
    expect(html).toContain('Which scale is this on?');
    expect(html).toContain('Bench balance');
    expect(html).toContain('Tag says 48.6500 g');
    expect(html).toContain('Check the weight');
  });
  it('"Sell the selected pieces" is closed with nothing selected, and the two result sentences are exact', async () => {
    const html = await screen('staff');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Sell the selected pieces/);
    expect(RETURN_WORDS.returned).toBe('Returned to the store.');
    expect(RETURN_WORDS.held).toBe('The weight is different. The owner has been told. The piece stays on approval until the owner decides.');
    expect(tagsToParam(['TAG-1', 'TAG-2'])).toBe('TAG-1,TAG-2');
  });
  it('a held line shows the waiting words and the gap; only the owner sees the decision panel', async () => {
    const owner = await screen('owner', HELD);
    const staff = await screen('staff', HELD);
    for (const html of [owner, staff]) {
      expect(html).toContain('Weight differs · waiting for the owner');
      expect(html).toContain('0.0500 g less than the tag');
    }
    expect(owner).toContain('Accept it back into stock');
    expect(owner).toContain('Do not accept');
    expect(staff).not.toContain('Accept it back into stock');
    expect(staff).not.toContain('Do not accept');
    expect(gapWords('0.0500')).toBe('0.0500 g more than the tag');
  });
  it('settled lines read Returned to the store or Sold with the stock-out code', () => {
    expect(lineWords({ status: 'returned', soldOn: null })).toBe('Returned to the store');
    expect(lineWords({ status: 'sold', soldOn: 'SO-109' })).toBe('Sold · SO-109');
  });
  it('a closed memo says every piece is back or sold, keeps the print button and has no sell button', async () => {
    const html = await screen(
      'staff',
      record({ status: 'closed', state: 'closed', label: 'Closed', lines: [line(1, { status: 'returned' }), line(2, { status: 'sold', soldOn: 'SO-109' })] }),
    );
    expect(html).toContain('All pieces are back or sold.');
    expect(html).toContain('Print the memo');
    expect(html).not.toContain('Sell the selected pieces');
    expect(html).toContain('Sold · SO-109');
  });
  it('shows the lead code as a link when the memo has a lead', async () => {
    const html = await screen('staff', record({ leadId: 'LD-2026-208' }));
    expect(html).toContain('LD-2026-208');
    expect(html).not.toContain('No lead');
  });
});
