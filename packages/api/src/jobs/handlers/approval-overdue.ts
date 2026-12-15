/**
 * Approvals past their due date. Daily at 09:05 Asia/Kolkata (after the 9 am wishes). Each open memo
 * whose due date is before the shop date, that has a line still out or held and has not been told
 * to the owner yet, gives the owners one notice (approval_overdue, group late), guarded by the key
 * '<memo code>:overdue' and approvals.overdue_notified_at. It never repeats for the same memo; the
 * Decisions home shows the overdue card on every day the memo stays overdue.
 */
import { journeyDateLabel, shopDate } from '@goldsmith/shared';
import { usersWithRoles } from '../../notifications/event-rules.js';
import { createNotifications } from '../../notifications/notification-store.js';
import type { JobDefinition } from '../job-definition.js';
import { writeJobAudit } from '../job-audit.js';

const LABEL = 'approval overdue';

export const approvalOverdueJob: JobDefinition = {
  name: 'approval-overdue',
  label: LABEL,
  schedule: { kind: 'daily', hour: 9, minute: 5 },
  maxAttempts: 3,
  async handler(tx, ctx) {
    const today = shopDate(ctx.now.getTime());
    const { rows } = await tx.client.query<{ id: string; code: string; due_date: string; piece_count: number }>(
      `select a.id, a.code, a.due_date::text as due_date,
              (select count(*)::int from approval_pieces ap
                where ap.shop_id = a.shop_id and ap.approval_id = a.id and ap.status in ('out', 'held')) as piece_count
         from approvals a
        where a.shop_id = $1 and a.status = 'open' and a.due_date < $2::date and a.overdue_notified_at is null
          and exists (select 1 from approval_pieces ap
                       where ap.shop_id = a.shop_id and ap.approval_id = a.id and ap.status in ('out', 'held'))
        order by a.due_date, a.code
          for update of a`,
      [ctx.shop.shopId, today],
    );
    if (rows.length === 0) return;
    const owners = await usersWithRoles(tx.client, ctx.shop, ['owner']);
    for (const memo of rows) {
      if (!(await ctx.claimKey(`${memo.code}:overdue`))) continue;
      await createNotifications(tx, ctx.shop, {
        sourceKey: `approval:${memo.id}:overdue`,
        sourceEventName: 'Memo on approval passed its due date',
        kind: 'approval_overdue',
        entityType: 'approval',
        entityId: memo.code,
        variables: { memoId: memo.code, pieceCount: memo.piece_count, dueDate: journeyDateLabel(memo.due_date) },
        recipients: owners,
        at: ctx.now,
      });
      await tx.client.query('update approvals set overdue_notified_at = $3 where shop_id = $1 and id = $2', [ctx.shop.shopId, memo.id, ctx.now]);
      await writeJobAudit(tx.client, ctx.shop, LABEL, {
        kind: 'approval_overdue',
        at: ctx.now,
        summary: `${memo.code} passed its due date of ${memo.due_date} with ${memo.piece_count} ${memo.piece_count === 1 ? 'piece' : 'pieces'} still out`,
        reference: memo.code,
        before: { overdueNotifiedAt: null },
        after: { overdueNotifiedAt: ctx.now.toISOString() },
      });
    }
  },
};
