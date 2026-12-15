/**
 * Two memos made at once for one piece: one commits, the other is told the piece is already on the first.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import { pieceRow, transitionsOf } from '../stock/stock-test-helpers.js';
import { APPROVAL_MESSAGES, type ApprovalHarness, DUE, memoCount, refusedWith, startApprovalHarness, stockTags } from './approval-test-helpers.js';
describeDb('createApproval races', () => {
  let h: ApprovalHarness;
  beforeAll(async () => {
    h = await startApprovalHarness({ poolSize: 30 });
    await stockTags(h, 'TAG-C1');
  });
  afterAll(async () => {
    await h?.close();
  });
  it('two creates for one piece: one wins and the other is refused with the winner\'s memo', async () => {
    const body = { customerId: h.customer, dueDate: DUE, tagNos: ['TAG-C1'] };
    const { winner, losers } = expectExactlyOne(
      await releaseTogether([() => h.call('createApproval', body, { session: h.session }), () => h.call('createApproval', body, { session: h.deepak })]),
    );
    expect(winner.body.id).toBe('APR-2026-001');
    expect(losers).toEqual([refusedWith(APPROVAL_MESSAGES.alreadyOnApproval('TAG-C1', 'APR-2026-001'))]);
    expect(await memoCount(h)).toBe(1);
    expect((await pieceRow(h, 'TAG-C1')).status).toBe('on_approval');
    expect(await transitionsOf(h, 'TAG-C1')).toHaveLength(1);
  });
});
