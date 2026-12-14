/**
 * Return Approval Piece: a returned piece is weighed on an active scale. A weight within the half-step
 * ceiling puts it back in stock; a different one holds the line for the owner and leaves it on approval.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { KARIGAR_REFUSED } from '../leads/lead-test-helpers.js';
import { outboxOf, pieceRow, transitionsOf } from '../stock/stock-test-helpers.js';
import {
  APPROVAL_MESSAGES,
  type ApprovalHarness,
  auditCount,
  auditEntries,
  giveBack,
  lineRows,
  memoRow,
  refusedWith,
  sellFromMemo,
  sendOut,
  startApprovalHarness,
  stockTags,
  TAG_GROSS,
} from './approval-test-helpers.js';
describeDb('returnApprovalPiece', () => {
  let h: ApprovalHarness;
  let code = '';
  beforeAll(async () => {
    h = await startApprovalHarness();
    await stockTags(h, 'TAG-R1', 'TAG-R2', 'TAG-R3', 'TAG-R4', 'TAG-R5');
    await stockTags(h, 'TAG-X1');
    code = (await sendOut(h, ['TAG-R1', 'TAG-R2', 'TAG-R3', 'TAG-R4'])).body.id as string;
  });
  afterAll(async () => {
    await h?.close();
  });
  it('the same weight puts the piece back in stock and records the line returned', async () => {
    const res = await giveBack(h, code, 'TAG-R1', TAG_GROSS);
    expect(res).toEqual({ status: 200, body: { ok: true, outcome: 'returned', gapG: '0.0000', closed: false } });
    expect((await pieceRow(h, 'TAG-R1')).status).toBe('in_stock');
    expect((await transitionsOf(h, 'TAG-R1')).find((t) => t.operation === 'approval_returned')).toMatchObject({ from_status: 'on_approval', to_status: 'in_stock', operation: 'approval_returned' });
    const line = (await lineRows(h, code))[0];
    expect(line).toMatchObject({ tag_no: 'TAG-R1', status: 'returned' });
    expect(line.returned_at).not.toBeNull();
    expect(await auditEntries(h, 'approval_piece_returned')).toEqual([
      expect.objectContaining({ entity_type: 'approval', entity_id: code, reference: 'TAG-R1', before_value: { lineStatus: 'out', grossG: 486500 }, after_value: { lineStatus: 'returned', grossG: 486500, scale: 'SC-BENCH' } }),
    ]);
    expect(await outboxOf(h, 'approval.moved', 'TAG-R1')).toHaveLength(2);
    expect((await memoRow(h, code)).status).toBe('open');
  });
  it('a weight inside the ceiling of a coarse scale matches, and the tag is matched ignoring case', async () => {
    // SC-PLAT reads 0.01 g: a gap of 0.0030 g is within half a step (2 x 30 <= 100).
    const res = await giveBack(h, code, 'tag-r2', '48.6530', 'SC-PLAT');
    expect(res).toEqual({ status: 200, body: { ok: true, outcome: 'returned', gapG: '0.0030', closed: false } });
    expect((await pieceRow(h, 'TAG-R2')).status).toBe('in_stock');
  });
  it('a different weight holds the line, keeps the piece on approval and out of stock, and records the weighing', async () => {
    const res = await giveBack(h, code, 'TAG-R3', '48.6000');
    expect(res).toEqual({ status: 200, body: { ok: true, outcome: 'held', gapG: '-0.0500', closed: false } });
    expect((await pieceRow(h, 'TAG-R3')).status).toBe('on_approval');
    expect(await transitionsOf(h, 'TAG-R3')).toHaveLength(1);
    expect((await lineRows(h, code))[2]).toMatchObject({ tag_no: 'TAG-R3', status: 'held', held_gross_units: 486000, held_gap_units: -500 });
    expect(await auditEntries(h, 'approval_return_mismatch')).toEqual([
      expect.objectContaining({
        entity_id: code,
        reference: 'TAG-R3',
        before_value: { lineStatus: 'out', grossG: 486500 },
        after_value: { lineStatus: 'held', grossG: 486000, gapG: -500, scale: 'SC-BENCH' },
      }),
    ]);
    expect(await outboxOf(h, 'approval.moved', 'TAG-R3')).toHaveLength(2);
    const can = await h.asStaff('listPieces', { filter: 'can_sell' });
    expect((can.body.items as Array<{ tagNo: string }>).map((p) => p.tagNo)).not.toContain('TAG-R3');
  });
  it('a gap just over the ceiling is held; a heavier piece reads a positive gap', async () => {
    const res = await giveBack(h, code, 'TAG-R4', '48.6551', 'SC-PLAT');
    expect(res.body).toMatchObject({ outcome: 'held', gapG: '0.0051' });
  });
  it('a retired or unknown scale and a weight with five decimals are refused and nothing changes', async () => {
    await stockTags(h, 'TAG-R6');
    const other = (await sendOut(h, ['TAG-R6'])).body.id as string;
    const before = await auditCount(h);
    for (const scaleId of ['SC-OLD', 'SC-NOPE']) {
      expect(await giveBack(h, other, 'TAG-R6', TAG_GROSS, scaleId), scaleId).toMatchObject({ status: 400, body: { code: 'validation', field: 'scaleId' } });
    }
    expect((await giveBack(h, other, 'TAG-R6', '48.65001')).status).toBe(400);
    expect((await giveBack(h, other, 'TAG-R6', '')).status).toBe(400);
    expect(await auditCount(h)).toBe(before);
    expect((await pieceRow(h, 'TAG-R6')).status).toBe('on_approval');
  });
  it('a held line, a settled line, a tag not on the memo and an unknown memo are refused', async () => {
    expect(await giveBack(h, code, 'TAG-R3', TAG_GROSS)).toEqual(refusedWith(APPROVAL_MESSAGES.heldWaiting('TAG-R3')));
    expect(await giveBack(h, code, 'TAG-R1', TAG_GROSS)).toEqual(refusedWith(APPROVAL_MESSAGES.settled('TAG-R1')));
    expect(await giveBack(h, code, 'TAG-X1', TAG_GROSS)).toEqual(refusedWith(APPROVAL_MESSAGES.notOnMemo('TAG-X1')));
    expect((await giveBack(h, 'APR-2026-099', 'TAG-R1', TAG_GROSS)).status).toBe(404);
  });
  it('the last settled line closes the memo; a sold piece cannot be returned; a karigar is refused', async () => {
    await stockTags(h, 'TAG-S1', 'TAG-S2');
    const memo = (await sendOut(h, ['TAG-S1', 'TAG-S2'])).body.id as string;
    expect((await sellFromMemo(h, memo, ['TAG-S2'])).status).toBe(200);
    expect(await giveBack(h, memo, 'TAG-S2', TAG_GROSS)).toEqual(refusedWith(APPROVAL_MESSAGES.settled('TAG-S2')));
    expect(await h.call('returnApprovalPiece', { approvalId: memo, tagNo: 'TAG-S1', grossG: TAG_GROSS, scaleId: 'SC-BENCH' }, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
    const res = await giveBack(h, memo, 'TAG-S1', TAG_GROSS);
    expect(res.body).toMatchObject({ outcome: 'returned', closed: true });
    expect(await memoRow(h, memo)).toMatchObject({ status: 'closed' });
    expect((await memoRow(h, memo)).closed_at).not.toBeNull();
    expect((await auditEntries(h, 'approval_closed')).filter((e) => e.entity_id === memo)).toHaveLength(1);
    expect(await giveBack(h, memo, 'TAG-S1', TAG_GROSS)).toEqual(refusedWith(APPROVAL_MESSAGES.settled('TAG-S1')));
  });
});
