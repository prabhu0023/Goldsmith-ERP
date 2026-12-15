/**
 * Create Approval: a memo APR-<year>-NNN for an existing customer moves in-stock pieces to
 * on_approval, writes the audit entries and the live events, and refuses without writing anything.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addLineLead } from '../leads/lead-routing-helpers.js';
import { KARIGAR_REFUSED } from '../leads/lead-test-helpers.js';
import { addStockPiece, outboxOf, pieceRow, stateAuditOf, transitionsOf } from '../stock/stock-test-helpers.js';
import {
  APPROVAL_MESSAGES,
  type ApprovalHarness,
  auditCount,
  auditEntries,
  DUE,
  lineRows,
  memoCount,
  memoRow,
  refusedWith,
  sendOut,
  startApprovalHarness,
  stockTags,
} from './approval-test-helpers.js';
describeDb('createApproval', () => {
  let h: ApprovalHarness;
  beforeAll(async () => {
    h = await startApprovalHarness();
    await stockTags(h, 'TAG-A1', 'TAG-A2', 'TAG-A3', 'TAG-A4', 'TAG-A5', 'TAG-A6');
  });
  afterAll(async () => {
    await h?.close();
  });
  it('makes APR-2026-001: both pieces go on approval, with transitions, audit entries and live events', async () => {
    const res = await sendOut(h, ['tag-a1', 'TAG-A2'], { note: 'Wedding trial' });
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'APR-2026-001' } });
    expect(await memoRow(h, 'APR-2026-001')).toMatchObject({ status: 'open', closed_at: null, due_date: DUE, lead_id: null, note: 'Wedding trial' });
    expect((await lineRows(h, 'APR-2026-001')).map((l) => [l.position, l.tag_no, l.status])).toEqual([
      [0, 'TAG-A1', 'out'],
      [1, 'TAG-A2', 'out'],
    ]);
    for (const tag of ['TAG-A1', 'TAG-A2']) {
      expect((await pieceRow(h, tag)).status).toBe('on_approval');
      expect(await transitionsOf(h, tag)).toEqual([expect.objectContaining({ from_status: 'in_stock', to_status: 'on_approval', operation: 'approval_created' })]);
      expect(await stateAuditOf(h, tag)).toHaveLength(1);
      expect(await outboxOf(h, 'approval.moved', tag)).toHaveLength(1);
    }
    const created = await auditEntries(h, 'approval_created');
    expect(created).toEqual([
      expect.objectContaining({
        entity_type: 'approval',
        entity_id: 'APR-2026-001',
        reference: null,
        summary: `APR-2026-001: 2 pieces out for ${h.customer} due ${DUE}`,
        after_value: { customerId: h.customer, leadId: null, dueDate: DUE, tags: ['TAG-A1', 'TAG-A2'] },
      }),
    ]);
    expect(JSON.stringify(created)).not.toMatch(/Meera|98840/);
  });
  it('a piece already on a memo is refused with that memo, and so is a piece that is not in stock; nothing is written', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-D1', status: 'draft' });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-B1', status: 'billed', soldAt: new Date('2026-11-10T05:00:00Z') });
    const before = { memos: await memoCount(h), audit: await auditCount(h), moved: (await outboxOf(h, 'approval.moved')).length };
    expect(await sendOut(h, ['TAG-A3', 'TAG-A1'])).toEqual(refusedWith(APPROVAL_MESSAGES.alreadyOnApproval('TAG-A1', 'APR-2026-001')));
    expect(await sendOut(h, ['TAG-A3', 'TAG-D1'])).toEqual(refusedWith(APPROVAL_MESSAGES.notInStock('TAG-D1')));
    expect(await sendOut(h, ['TAG-B1'])).toEqual(refusedWith(APPROVAL_MESSAGES.notInStock('TAG-B1')));
    expect({ memos: await memoCount(h), audit: await auditCount(h), moved: (await outboxOf(h, 'approval.moved')).length }).toEqual(before);
    expect((await pieceRow(h, 'TAG-A3')).status).toBe('in_stock');
  });
  it('the customer must exist and be picked; the list, the due date and the shape are checked', async () => {
    const before = await memoCount(h);
    expect((await sendOut(h, ['TAG-A3'], { customerId: 'CU-NOPE' })).status).toBe(404);
    expect(await sendOut(h, ['TAG-A3'], { customerId: '  ' })).toEqual(refusedWith(APPROVAL_MESSAGES.pickCustomer));
    expect(await sendOut(h, [])).toEqual(refusedWith(APPROVAL_MESSAGES.noPieces));
    for (const dueDate of ['', 'tomorrow', '2026-02-31', '20-12-2026']) {
      expect(await sendOut(h, ['TAG-A3'], { dueDate }), dueDate).toEqual(refusedWith(APPROVAL_MESSAGES.dueDate));
    }
    expect((await sendOut(h, ['TAG-A3'], { dueDate: undefined })).status).toBe(400);
    expect((await sendOut(h, ['TAG-A3'], { priceINR: 100 })).status).toBe(400);
    expect((await sendOut(h, ['TAG-NOPE'])).status).toBe(404);
    expect(await memoCount(h)).toBe(before);
  });
  it('a memo for a lead stores the lead and names it in the audit entry; a closed lead is refused', async () => {
    await addLineLead(h, 'LD-2026-801', [{ name: 'Ring' }], 'being_worked', h.userId);
    await addLineLead(h, 'LD-2026-802', [{ name: 'Ring' }], 'lost');
    expect(await sendOut(h, ['TAG-A3'], { leadId: 'LD-2026-802' })).toEqual(refusedWith('This lead is closed.'));
    expect((await sendOut(h, ['TAG-A3'], { leadId: 'LD-2026-999' })).status).toBe(404);
    const res = await sendOut(h, ['TAG-A3'], { leadId: 'LD-2026-801' });
    expect(res.status).toBe(200);
    const code = res.body.id as string;
    expect((await memoRow(h, code)).lead_id).not.toBeNull();
    const entries = (await auditEntries(h, 'approval_created')).filter((e) => e.entity_id === code);
    expect(entries[0]).toMatchObject({ reference: 'LD-2026-801', after_value: { leadId: 'LD-2026-801' } });
  });
  it('staff and the owner may send a memo; a karigar may not', async () => {
    expect((await h.asOwner('createApproval', { customerId: h.customer, dueDate: DUE, tagNos: ['TAG-A4'] })).status).toBe(200);
    expect(await h.call('createApproval', { customerId: h.customer, dueDate: DUE, tagNos: ['TAG-A5'] }, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
    expect((await pieceRow(h, 'TAG-A5')).status).toBe('in_stock');
  });
});
