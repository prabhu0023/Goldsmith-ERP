/**
 * A piece out on approval is kept out of every other path: a plain sale, a second memo, a lead link,
 * a scrap request, an edit proposal, a broadcast draft, a problem and a weight edit are all refused;
 * the stock list and totals leave it out and its design is not sold out.
 */
import { DomainError, EDIT_MESSAGES, SCRAP_MESSAGES, LEAD_ROUTE_MESSAGES, BROADCAST_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { assertPieceWritable } from '../../src/stock/piece-guards.js';
import { SALE } from '../stock/stock-out-test-helpers.js';
import { pieceRow } from '../stock/stock-test-helpers.js';
import { addCustomer } from '../customers/customer-test-helpers.js';
import { addDesign, addDesignPiece, type DesignHarness, startDesignHarness } from '../designs/design-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addLineLead } from '../leads/lead-routing-helpers.js';
import {
  APPROVAL_MESSAGES,
  type ApprovalHarness,
  memoCount,
  refusedWith,
  sendOut,
  startApprovalHarness,
  stockTags,
} from './approval-test-helpers.js';
describeDb('a piece on approval is kept out of the other paths', () => {
  let h: ApprovalHarness;
  const TAG = 'TAG-K1';
  beforeAll(async () => {
    h = await startApprovalHarness();
    await stockTags(h, TAG, 'TAG-K2', 'TAG-K3');
    expect((await sendOut(h, [TAG])).body.id).toBe('APR-2026-001');
  });
  afterAll(async () => {
    await h?.close();
  });
  it('stockOut without a memo names the memo; another memo and another memo sale are refused', async () => {
    expect(await h.asStaff('stockOut', { tagNos: [TAG], ...SALE })).toEqual(refusedWith(APPROVAL_MESSAGES.onApproval(TAG, 'APR-2026-001')));
    expect(await sendOut(h, [TAG])).toEqual(refusedWith(APPROVAL_MESSAGES.alreadyOnApproval(TAG, 'APR-2026-001')));
    expect(await memoCount(h)).toBe(1);
    expect((await pieceRow(h, TAG)).status).toBe('on_approval');
  });
  it('lead linking, scrap request, edit proposal, broadcast draft and problem raise are refused', async () => {
    await addLineLead(h, 'LD-2026-811', [{ name: 'Ring' }], 'being_worked', h.userId);
    expect(await h.asStaff('linkLeadLineToStock', { leadId: 'LD-2026-811', lineNo: 0, tagNo: TAG })).toEqual(
      refusedWith(LEAD_ROUTE_MESSAGES.notInStock(TAG)),
    );
    expect(await h.asStaff('requestScrap', { tagNo: TAG, reason: 'Melt it down for a new design' })).toEqual(refusedWith(SCRAP_MESSAGES.notInStock(TAG)));
    expect(await h.asStaff('proposeEdit', { tagNo: TAG, field: 'name', to: 'New name', reason: 'Wrong name on the tag' })).toEqual(
      refusedWith(EDIT_MESSAGES.notInStock(TAG)),
    );
    expect(await h.asStaff('createBroadcastDraft', { audience: 'All', templateId: 'new', pieceIds: [TAG] })).toEqual(
      refusedWith(BROADCAST_MESSAGES.notInStock(TAG)),
    );
    const problem = await h.asStaff('raiseProblem', { targetKind: 'piece', targetId: TAG, text: 'Stone is loose on this piece' });
    expect(problem.status).toBe(422);
    expect((await pieceRow(h, TAG)).status).toBe('on_approval');
    expect((await h.pool.query('select 1 from problems where shop_id = $1', [h.shop.shopId])).rowCount).toBe(0);
  });
  it('weight, tag and status writes are refused while it is out', () => {
    for (const field of ['grossG', 'stoneG', 'tagNo', 'status'] as const) {
      expect(() => assertPieceWritable({ tagNo: TAG, status: 'on_approval' }, [field])).toThrow(new DomainError(APPROVAL_MESSAGES.weightsLocked(TAG)));
    }
    expect(() => assertPieceWritable({ tagNo: TAG, status: 'in_stock' }, ['grossG'])).not.toThrow();
    expect(APPROVAL_MESSAGES.weightsLocked(TAG)).toBe('TAG-K1 is on approval. Its weights are locked until it comes back.');
  });
  it('listPieces can_sell and readStockTotals leave it out', async () => {
    const list = await h.asStaff('listPieces', { filter: 'can_sell' });
    expect((list.body.items as Array<{ tagNo: string }>).map((p) => p.tagNo).sort()).toEqual(['TAG-K2', 'TAG-K3']);
    expect(list.body.counts).toMatchObject({ canSell: 2 });
    expect((await h.asStaff('readStockTotals', {})).body).toMatchObject({ inStockCount: 2 });
  });
});
describeDb('a design with a piece out on approval', () => {
  let h: DesignHarness;
  beforeAll(async () => {
    h = await startDesignHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  it('is not sold out until the piece is sold, and is sold out after', async () => {
    const design = await addDesign(h, { code: 'DS-801', name: 'Peacock Pendant' });
    await addDesignPiece(h, { tagNo: 'TAG-DS1', designId: design });
    const customer = await addCustomer(h, { name: 'Meera Iyer', phone: null });
    const soldOut = async () => ((await h.call('listSoldOutDesigns', {}, { session: h.session })).body.items as Array<{ designId: string }>).map((d) => d.designId);
    expect(await soldOut()).toEqual([]);
    const memo = await h.call('createApproval', { customerId: customer.code, dueDate: '2026-12-20', tagNos: ['TAG-DS1'] }, { session: h.session });
    expect(memo.status).toBe(200);
    expect(await soldOut()).toEqual([]);
    const sale = await h.call(
      'stockOut',
      { tagNos: ['TAG-DS1'], reference: 'REF-1', invoiceNo: 'INV-1', approvalId: memo.body.id },
      { session: h.session },
    );
    expect(sale.status).toBe(200);
    expect(await soldOut()).toEqual(['DS-801']);
  });
});
