/**
 * The daily approval-overdue job (09:05 Asia/Kolkata): one owner notice per memo past its due date that
 * still has a piece out or held, never repeated, with a System audit entry.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { approvalOverdueJob } from '../../src/jobs/handlers/approval-overdue.js';
import { describeDb } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock, runsOf } from '../jobs/job-test-helpers.js';
import { type ApprovalHarness, auditEntries, giveBack, sellFromMemo, sendOut, startApprovalHarness, stockTags, TAG_GROSS } from './approval-test-helpers.js';

/** 09:05 Asia/Kolkata on 21 and 22 November 2026. */
const RUN_21_NOV = '2026-11-21T03:35:00Z';
const RUN_22_NOV = '2026-11-22T03:35:00Z';

describeDb('approval overdue job', () => {
  let h: ApprovalHarness;
  const notices = async () =>
    (
      await h.pool.query<{ role: string; entity_id: string; source_key: string; variables: Record<string, unknown> }>(
        `select u.role, n.entity_id, n.source_key, n.variables from notifications n
           join users u on u.shop_id = n.shop_id and u.id = n.recipient_user_id
          where n.shop_id = $1 and n.kind = 'approval_overdue' and n.channel = 'app' order by n.entity_id`,
        [h.shop.shopId],
      )
    ).rows;
  const notifiedAt = async (code: string) =>
    (await h.pool.query<{ overdue_notified_at: Date | null }>('select overdue_notified_at from approvals where shop_id = $1 and code = $2', [h.shop.shopId, code]))
      .rows[0].overdue_notified_at;
  beforeAll(async () => {
    h = await startApprovalHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  it('a memo due yesterday with a line out notifies the owner once; a closed memo, a sold memo and one due today do not', async () => {
    await stockTags(h, 'TAG-D1', 'TAG-D2', 'TAG-D3', 'TAG-D4', 'TAG-D5');
    const late = (await sendOut(h, ['TAG-D1', 'TAG-D2'], { dueDate: '2026-11-20' })).body.id as string;
    const today = (await sendOut(h, ['TAG-D3'], { dueDate: '2026-11-21' })).body.id as string;
    const returned = (await sendOut(h, ['TAG-D4'], { dueDate: '2026-11-20' })).body.id as string;
    const sold = (await sendOut(h, ['TAG-D5'], { dueDate: '2026-11-20' })).body.id as string;
    expect((await giveBack(h, returned, 'TAG-D4', TAG_GROSS)).body).toMatchObject({ closed: true });
    expect((await sellFromMemo(h, sold, ['TAG-D5'])).status).toBe(200);
    const clock = manualClock(RUN_21_NOV);
    const scheduler = makeScheduler(h.pool, clock, h.shop, [approvalOverdueJob]);
    await scheduler.tick();
    expect(await notices()).toEqual([
      { role: 'owner', entity_id: late, source_key: expect.stringMatching(/^approval:.+:overdue$/), variables: { memoId: late, pieceCount: 2, dueDate: '20 Nov 2026' } },
    ]);
    expect(await notifiedAt(late)).toEqual(new Date(RUN_21_NOV));
    expect(await notifiedAt(today)).toBeNull();
    const list = await h.asOwner('listMyNotifications', {});
    expect((list.body.items as Array<{ kind: string; text: string; route: string }>).find((i) => i.kind === 'approval_overdue')).toMatchObject({
      text: `${late} is overdue · 2 pieces still out, due 20 Nov 2026`,
      route: 'approval-memo',
    });
    // A second run the same day and the next day send nothing again for the same memo; the memo due
    // today is overdue from 22 November and is told once then.
    await scheduler.tick();
    clock.set(RUN_22_NOV);
    await scheduler.tick();
    await scheduler.tick();
    expect((await notices()).map((n) => n.entity_id)).toEqual([late, today].sort());
    expect(await runsOf(h.pool, h.shop, 'approval-overdue')).toHaveLength(2);
    expect(await auditEntries(h, 'approval_overdue')).toEqual([
      expect.objectContaining({ entity_type: 'approval', entity_id: late, reference: late, actor_name: 'System (approval overdue)' }),
      expect.objectContaining({ entity_type: 'approval', entity_id: today, reference: today, actor_name: 'System (approval overdue)' }),
    ]);
  });
});
