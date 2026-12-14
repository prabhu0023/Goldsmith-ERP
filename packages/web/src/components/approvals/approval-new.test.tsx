import { APPROVAL_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { defineQuery } from '../../query/query-client';
import { renderAs } from '../../test-support/render-as';
import { pieceQuery, stockListInput } from '../stock/stock-queries';
import { saleLeadQuery } from '../stock/stock-out-queries';
import { cacheWith, CUSTOMER } from './approval-test-support';
import { ApprovalNew } from './ApprovalNew';
import { memoStrip } from './approval-queries';
const card = { tagNo: 'TAG-8841', name: 'Antique Kundan Choker', purity: '22K', style: null, collection: null, huid: null, status: 'in_stock', version: 1, grossG: '48.6500', stoneG: '7.0600', pureGoldG: '41.5900', inStockAt: null, soldAt: null, photoFileId: null };
const stockDef = defineQuery({ op: 'listPieces', input: stockListInput('can_sell', '') });
const stockAnswer = { ok: true, items: [card], nextCursor: null, pageSize: 24, counts: { canSell: 1, withQc: 0, soldOut: 0, billed: 0 } };
const LEAD = { ok: true, lead: { id: 'LD-2026-208', title: 'Bridal set for Meera', customerId: CUSTOMER.id, customerName: CUSTOMER.name } };
describe('send jewellery on approval', () => {
  it('shows the three numbered sections, the totals strip and both save buttons, with no way to add a customer', async () => {
    const { queries } = await cacheWith([{ def: stockDef, answer: stockAnswer }]);
    const html = renderAs('Rajesh Verma', 'staff', <ApprovalNew />, { queries });
    for (const text of ['Customer', 'Due back', 'Pieces', 'Any date you agree with the customer', 'Pick from stock', 'Add TAG-8841', 'Save memo', 'Save and print', 'Gross', 'Stone', 'Net']) {
      expect(html).toContain(text);
    }
    expect(html).not.toMatch(/Add a customer|customer-new/);
    expect(html).not.toMatch(/₹|INR|Amount/);
  });
  it('the due date field is required and the buttons stay closed until customer, due date and a piece are set', async () => {
    const { queries } = await cacheWith([{ def: stockDef, answer: stockAnswer }]);
    const html = renderAs('Rajesh Verma', 'staff', <ApprovalNew />, { queries });
    expect(html).toMatch(/<input[^>]*type="date"[^>]*required|<input[^>]*required[^>]*type="date"/);
    expect(html).toContain(APPROVAL_MESSAGES.pickCustomer);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Save memo/);
  });
  it('opened from a lead it starts with the lead customer', async () => {
    const { queries } = await cacheWith([
      { def: stockDef, answer: stockAnswer },
      { def: saleLeadQuery('LD-2026-208'), answer: LEAD },
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <ApprovalNew initialLeadId="LD-2026-208" />, { queries });
    expect(html).toContain('Going to');
    expect(html).toContain('Meera Nair');
    expect(html).toContain('LD-2026-208');
    expect(html).not.toContain(APPROVAL_MESSAGES.pickCustomer);
  });
  it('opened from a lead with no customer it shows the lead code and asks to pick an existing customer', async () => {
    const { queries } = await cacheWith([
      { def: stockDef, answer: stockAnswer },
      { def: saleLeadQuery('LD-2026-209'), answer: { ok: true, lead: { id: 'LD-2026-209', title: 'Walk-in enquiry', customerId: null, customerName: null } } },
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <ApprovalNew initialLeadId="LD-2026-209" />, { queries });
    expect(html).toContain('For lead');
    expect(html).toContain('LD-2026-209');
    expect(html).not.toContain('Going to');
    expect(html).toContain(APPROVAL_MESSAGES.pickCustomer);
    expect(html).toContain('Pick a customer who is already in the book.');
  });
  it('the totals strip adds gross, stone and net by integer units', () => {
    expect(memoStrip([{ grossG: '48.6500', stoneG: '7.0600' }, { grossG: '13.2000', stoneG: '0.6000' }])).toEqual({
      count: 2,
      grossG: '61.8500',
      stoneG: '7.6600',
      netG: '54.1900',
    });
    expect(memoStrip([])).toEqual({ count: 0, grossG: '0.0000', stoneG: '0.0000', netG: '0.0000' });
    expect(pieceQuery('TAG-1').op).toBe('readPiece');
  });
});
