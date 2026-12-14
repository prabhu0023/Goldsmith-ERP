/**
 * The sold path: stockOut with an approvalId marks only the chosen lines sold, links the stock-out code,
 * takes the customer from the memo, and closes the memo when every line is returned or sold.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addCustomer } from '../customers/customer-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addLineLead } from '../leads/lead-routing-helpers.js';
import { pieceRow, transitionsOf } from '../stock/stock-test-helpers.js';
import {
  APPROVAL_MESSAGES,
  type ApprovalHarness,
  auditEntries,
  giveBack,
  lineRows,
  memoRow,
  refusedWith,
  sellFromMemo,
  sendOut,
  startApprovalHarness,
  stockOutRows,
  stockTags,
  TAG_GROSS,
} from './approval-test-helpers.js';
describeDb('stockOut with an approvalId', () => {
  let h: ApprovalHarness;
  beforeAll(async () => {
    h = await startApprovalHarness();
    await stockTags(h, 'TAG-P1', 'TAG-P2', 'TAG-P3', 'TAG-P4', 'TAG-P5', 'TAG-P6');
  });
  afterAll(async () => {
    await h?.close();
  });
  const history = async () =>
    (await h.pool.query('select tag_no from customer_history ch join customers c on c.id = ch.customer_id where c.shop_id = $1 and c.code = $2 order by position', [h.shop.shopId, h.customer])).rows.map(
      (r) => r.tag_no,
    );
  it('sells only the chosen lines: they become sold with the stock-out code, the others stay out and the memo stays open', async () => {
    const code = (await sendOut(h, ['TAG-P1', 'TAG-P2', 'TAG-P3'])).body.id as string;
    const sale = await sellFromMemo(h, code, ['tag-p1', 'TAG-P3']);
    expect(sale.status).toBe(200);
    const so = sale.body.id as string;
    expect((await lineRows(h, code)).map((l) => [l.tag_no, l.status, l.stock_out_code])).toEqual([
      ['TAG-P1', 'sold', so],
      ['TAG-P2', 'out', null],
      ['TAG-P3', 'sold', so],
    ]);
    expect((await pieceRow(h, 'TAG-P1')).status).toBe('billed');
    expect((await pieceRow(h, 'TAG-P2')).status).toBe('on_approval');
    expect((await transitionsOf(h, 'TAG-P1')).find((t) => t.operation === 'stock_out')).toMatchObject({ from_status: 'on_approval', to_status: 'billed', operation: 'stock_out' });
    expect(await memoRow(h, code)).toMatchObject({ status: 'open', closed_at: null });
    const rows = await stockOutRows(h);
    expect(rows.find((r) => r.code === so)).toMatchObject({ tags: ['TAG-P1', 'TAG-P3'] });
    expect((await h.pool.query('select c.code from stock_outs s join customers c on c.id = s.customer_id where s.code = $1', [so])).rows[0].code).toBe(h.customer);
    expect(await history()).toEqual(['TAG-P1', 'TAG-P3']);
    expect(await auditEntries(h, 'approval_piece_sold')).toEqual([
      expect.objectContaining({ entity_type: 'approval', entity_id: code, reference: so, detail: JSON.stringify({ tags: ['TAG-P1', 'TAG-P3'] }) }),
    ]);
    expect((await auditEntries(h, 'approval_closed')).filter((e) => e.entity_id === code)).toHaveLength(0);
    // A mixed memo closes when the last line is returned; the sold piece cannot come back.
    expect(await giveBack(h, code, 'TAG-P1', TAG_GROSS)).toEqual(refusedWith(APPROVAL_MESSAGES.settled('TAG-P1')));
    expect((await giveBack(h, code, 'TAG-P2', TAG_GROSS)).body).toMatchObject({ outcome: 'returned', closed: true });
    expect(await memoRow(h, code)).toMatchObject({ status: 'closed' });
  });
  it('selling the last open line closes the memo', async () => {
    const code = (await sendOut(h, ['TAG-P4', 'TAG-P5'])).body.id as string;
    expect((await giveBack(h, code, 'TAG-P4', TAG_GROSS)).body).toMatchObject({ closed: false });
    expect((await sellFromMemo(h, code, ['TAG-P5'])).status).toBe(200);
    expect(await memoRow(h, code)).toMatchObject({ status: 'closed' });
    expect((await auditEntries(h, 'approval_closed')).filter((e) => e.entity_id === code)).toHaveLength(1);
    // The closed memo takes no more sales.
    expect(await sellFromMemo(h, code, ['TAG-P5'])).toEqual(refusedWith(APPROVAL_MESSAGES.settled('TAG-P5')));
    expect(await sellFromMemo(h, code, ['TAG-P4'])).toEqual(refusedWith(APPROVAL_MESSAGES.settled('TAG-P4')));
  });
  it('another customer, a lead together with the memo, a tag not on the memo and a held line are refused; nothing is written', async () => {
    const code = (await sendOut(h, ['TAG-P6'])).body.id as string;
    await stockTags(h, 'TAG-P7', 'TAG-P8');
    const other = await addCustomer(h, { name: 'Anita Rao', phone: null });
    await addLineLead(h, 'LD-2026-821', [{ name: 'Ring' }], 'being_worked', h.userId);
    const before = (await stockOutRows(h)).length;
    expect(await sellFromMemo(h, code, ['TAG-P6'], { customerId: other.code })).toEqual(refusedWith(APPROVAL_MESSAGES.customerMismatch));
    expect(await sellFromMemo(h, code, ['TAG-P6'], { leadId: 'LD-2026-821' })).toEqual(refusedWith(APPROVAL_MESSAGES.memoAndLead));
    expect(await sellFromMemo(h, code, ['TAG-P6', 'TAG-P7'])).toEqual(refusedWith(APPROVAL_MESSAGES.notOnMemo('TAG-P7')));
    expect((await sellFromMemo(h, 'APR-2026-099', ['TAG-P6'])).status).toBe(404);
    expect((await giveBack(h, code, 'TAG-P6', '48.0000')).body).toMatchObject({ outcome: 'held' });
    expect(await sellFromMemo(h, code, ['TAG-P6'])).toEqual(refusedWith(APPROVAL_MESSAGES.heldWaiting('TAG-P6')));
    // The memo's own customer may be named.
    expect(await sellFromMemo(h, code, ['TAG-P6'], { customerId: h.customer })).toEqual(refusedWith(APPROVAL_MESSAGES.heldWaiting('TAG-P6')));
    expect((await stockOutRows(h)).length).toBe(before);
    expect((await pieceRow(h, 'TAG-P6')).status).toBe('on_approval');
    expect((await pieceRow(h, 'TAG-P7')).status).toBe('in_stock');
    expect((await lineRows(h, code))[0].status).toBe('held');
  });
  it('a memo sale with the memo customer named succeeds', async () => {
    await stockTags(h, 'TAG-P9');
    const code = (await sendOut(h, ['TAG-P9'])).body.id as string;
    expect((await sellFromMemo(h, code, ['TAG-P9'], { customerId: h.customer })).status).toBe(200);
  });
});
