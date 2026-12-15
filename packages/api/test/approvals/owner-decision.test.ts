/**
 * Owner decide approval return: the owner answers a piece that came back at a different weight. Accept
 * puts it back in stock; reject sends the line back to out so staff weigh it again.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { outboxOf, pieceRow, transitionsOf } from '../stock/stock-test-helpers.js';
import {
  APPROVAL_MESSAGES,
  type ApprovalHarness,
  auditEntries,
  giveBack,
  lineRows,
  memoRow,
  refusedWith,
  sendOut,
  startApprovalHarness,
  stockTags,
  TAG_GROSS,
} from './approval-test-helpers.js';
const OWNER_ONLY = {
  status: 403,
  body: { code: 'forbidden', message: 'Only the owner can decide on a piece that came back with a different weight.' },
};
describeDb('ownerDecideApprovalReturn', () => {
  let h: ApprovalHarness;
  let code = '';
  const decide = (tagNo: string, decision: 'accept' | 'reject', note: string, memo = code) =>
    h.asOwner('ownerDecideApprovalReturn', { approvalId: memo, tagNo, decision, note });
  beforeAll(async () => {
    h = await startApprovalHarness();
    await stockTags(h, 'TAG-O1', 'TAG-O2', 'TAG-O3');
    code = (await sendOut(h, ['TAG-O1', 'TAG-O2', 'TAG-O3'])).body.id as string;
    await giveBack(h, code, 'TAG-O1', '48.6000');
    await giveBack(h, code, 'TAG-O2', '48.7000');
    expect((await giveBack(h, code, 'TAG-O3', TAG_GROSS)).body).toMatchObject({ outcome: 'returned' });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('staff and a karigar are refused', async () => {
    const body = { approvalId: code, tagNo: 'TAG-O1', decision: 'accept', note: 'Checked the scale' };
    expect(await h.asStaff('ownerDecideApprovalReturn', body)).toEqual(OWNER_ONLY);
    expect(await h.call('ownerDecideApprovalReturn', body, { session: h.karigar })).toMatchObject({ status: 403 });
    expect((await lineRows(h, code))[0].status).toBe('held');
  });
  it('a note under three characters, a line that is not held and a tag not on the memo are refused', async () => {
    expect(await decide('TAG-O1', 'accept', ' ok ')).toEqual(refusedWith(APPROVAL_MESSAGES.decisionNote));
    expect(await decide('TAG-O3', 'accept', 'Looks right')).toEqual(refusedWith(APPROVAL_MESSAGES.notHeld('TAG-O3')));
    expect(await decide('TAG-ZZ', 'accept', 'Looks right')).toEqual(refusedWith(APPROVAL_MESSAGES.notOnMemo('TAG-ZZ')));
    expect((await decide('TAG-O1', 'accept', 'Looks right', 'APR-2026-099')).status).toBe(404);
    expect((await pieceRow(h, 'TAG-O1')).status).toBe('on_approval');
  });
  it('reject returns the line to out, leaves the piece on approval and a new weighing can settle it', async () => {
    expect(await decide('TAG-O1', 'reject', ' Weigh it again ')).toEqual({ status: 200, body: { ok: true, closed: false } });
    expect((await pieceRow(h, 'TAG-O1')).status).toBe('on_approval');
    expect((await lineRows(h, code))[0]).toMatchObject({ status: 'out', decision: 'rejected', decision_note: 'Weigh it again', held_gap_units: -500 });
    expect(await auditEntries(h, 'approval_return_decided')).toEqual([
      expect.objectContaining({ entity_id: code, reference: 'TAG-O1', reason: 'Weigh it again', after_value: { lineStatus: 'out', decision: 'rejected' } }),
    ]);
    expect(await outboxOf(h, 'approval.moved', 'TAG-O1')).toHaveLength(3);
    expect(await decide('TAG-O1', 'accept', 'Looks right')).toEqual(refusedWith(APPROVAL_MESSAGES.notHeld('TAG-O1')));
    expect((await giveBack(h, code, 'TAG-O1', TAG_GROSS)).body).toMatchObject({ outcome: 'returned', closed: false });
    expect((await lineRows(h, code))[0]).toMatchObject({ status: 'returned', decision: null, decision_note: null });
  });
  it('accept puts the piece back in stock with the note as the reason, and closes the memo with the last line', async () => {
    expect(await decide('TAG-O2', 'accept', 'Scale was off by a dust grain')).toEqual({ status: 200, body: { ok: true, closed: true } });
    expect((await pieceRow(h, 'TAG-O2')).status).toBe('in_stock');
    expect((await transitionsOf(h, 'TAG-O2')).find((t) => t.operation === 'approval_return_accepted')).toMatchObject({
      from_status: 'on_approval',
      to_status: 'in_stock',
      operation: 'approval_return_accepted',
      reason: 'Scale was off by a dust grain',
    });
    expect((await lineRows(h, code))[1]).toMatchObject({ status: 'returned', decision: 'accepted' });
    expect(await memoRow(h, code)).toMatchObject({ status: 'closed' });
    expect((await auditEntries(h, 'approval_closed')).filter((e) => e.entity_id === code)).toHaveLength(1);
    expect((await auditEntries(h, 'approval_return_decided')).map((e) => e.after_value)).toEqual(
      expect.arrayContaining([
        { lineStatus: 'out', decision: 'rejected' },
        { lineStatus: 'returned', decision: 'accepted' },
      ]),
    );
  });
});
