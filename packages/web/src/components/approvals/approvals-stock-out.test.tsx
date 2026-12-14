import { APPROVAL_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { StockOut } from '../stock/StockOut';
import { cannotJoinLine, checkTag, saleInput, splitRows, stockOutAction } from '../stock/stock-out-queries';
import { pieceQuery } from '../stock/stock-queries';
import { approvalQuery } from './approval-queries';
import { cacheWith, record } from './approval-test-support';
const piece = (tagNo: string, status: string, name = 'Antique Kundan Choker') => ({
  ok: true,
  piece: {
    tagNo, name, kind: 'Choker', collection: null, style: null, purity: '22K', huid: null, grossG: '48.6500', stoneG: '7.0600', pureGoldG: '41.5900', stoneCount: 0, size: null,
    status, version: 3, inStockAt: null, soldAt: null, daysInStock: null, madeBy: null, parcelId: null, designId: null, reorderCount: null, soldBy: null, scrapRequest: null,
    photoFileIds: [], edits: [], history: [], note: null, stockOut: null, stones: [], waxG: null,
  },
});
const sellersDef = { op: 'listSellers' } as const;
async function screen(tags: string[], status = 'on_approval') {
  const reads = [
    { def: approvalQuery('APR-2026-001'), answer: { ok: true, approval: record() } },
    ...tags.map((t) => ({ def: pieceQuery(t), answer: piece(t, status) })),
  ];
  const { queries, fake } = await cacheWith(reads);
  fake.on(sellersDef.op, () => ok({ ok: true, items: [], nextCursor: null, pageSize: 200 }));
  fake.on('listStockOuts', () => ok({ ok: true, items: [], nextCursor: null, pageSize: 4 }));
  return renderAs('Rajesh Verma', 'staff', <StockOut initialApprovalId="APR-2026-001" initialTags={tags} />, { queries });
}
describe('stock-out opened from a memo', () => {
  it('lists the memo pieces that are out, names the memo and its customer, and has no customer picker', async () => {
    const html = await screen(['TAG-8841', 'TAG-9040']);
    expect(html).toContain('From memo APR-2026-001');
    expect(html).toContain('Meera Nair');
    expect(html).toContain('TAG-8841');
    expect(html).toContain('TAG-9040');
    expect(html).toContain('the customer on the memo');
    expect(html).not.toMatch(/Add a customer|Name or phone/);
    expect(html).toContain('Take them out of stock');
  });
  it('a piece that is back in stock is not listed for the memo sale', async () => {
    const html = await screen(['TAG-8841'], 'in_stock');
    expect(html).toContain(APPROVAL_MESSAGES.notOnMemo('TAG-8841'));
  });
  it('without a memo an on-approval piece goes to the gone list with the on-approval sentence', () => {
    const read = { data: piece('TAG-8841', 'on_approval') as never };
    const rows = splitRows(['TAG-8841'], { 'TAG-8841': read as never });
    expect(rows.listed).toHaveLength(0);
    expect(rows.gone).toHaveLength(1);
    expect(checkTag(read as never)).toEqual({ ok: false, line: cannotJoinLine(rows.gone[0], false) });
    expect(cannotJoinLine(rows.gone[0], false)).toBe('TAG-8841 is on approval. Sell it from its memo.');
    const memoRows = splitRows(['TAG-8841'], { 'TAG-8841': read as never }, true);
    expect(memoRows.listed).toHaveLength(1);
    expect(checkTag(read as never, true)).toEqual({ ok: true, tagNo: 'TAG-8841' });
  });
  it('sends approvalId and no lead or customer; other sales still send theirs', () => {
    const base = { tagNos: ['TAG-8841'], sellerId: 'u-staff', reference: 'R1', invoiceNo: 'I1' };
    expect(saleInput({ ...base, leadId: '', approvalId: 'APR-2026-001', customerId: 'CU-001' })).toEqual({ ...base, approvalId: 'APR-2026-001' });
    expect(saleInput({ ...base, leadId: 'LD-1', approvalId: '', customerId: 'CU-001' })).toEqual({ ...base, leadId: 'LD-1', customerId: 'CU-001' });
    expect(saleInput({ ...base, leadId: '', approvalId: '', customerId: null })).toEqual(base);
  });
  it('the action refreshes the memo reads for a memo sale only', () => {
    const input = { tagNos: ['TAG-8841'], sellerId: 'u-staff', reference: 'R1', invoiceNo: 'I1', approvalId: 'APR-2026-001' };
    expect(stockOutAction.affects?.(input as never, undefined).map((r) => r.op)).toEqual(
      expect.arrayContaining(['listApprovals', 'readApproval', 'listPieces', 'readStockTotals', 'readRailBadges', 'readOwnerQueue']),
    );
    expect(stockOutAction.affects?.({ ...input, approvalId: undefined } as never, undefined).map((r) => r.op)).not.toContain('listApprovals');
  });
});
