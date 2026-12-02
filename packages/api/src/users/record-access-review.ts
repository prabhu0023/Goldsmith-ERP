/**
 * Record Access Review (EP-39-S12 AC3): the owner marks the review done for the users they went
 * through. The open review row is closed (or, before the reminder job's first run, a done row due
 * now is added) with the time, the owner, how many users were reviewed and how many of those are
 * now deactivated (deactivated from the review with deactivateUser). The next review opens, due
 * the review interval later, and `access_review_done` is audited (counts only, no names).
 *
 * The shop row is locked first, as for the user operations, so the deactivated count is not read
 * while a deactivation is half done. A reminder job that opens the first row at the same moment
 * is refused by the one-open index and answers conflict.
 */
import { ACCESS_REVIEW_MESSAGES, type contract } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { ApiError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { DAY_MS, insertOpenReview, nextReviewCode } from './access-review-store.js';
import { lockShopForUsers } from './user-store.js';

const CHANGED = 'Someone else changed the access review. Reload and try again.';

export function recordAccessReviewHandler(deps: { intervalDays: number }): Handler<typeof contract.recordAccessReview> {
  return async (tx, ctx, input) => {
    const shopId = ctx.shop.shopId;
    await lockShopForUsers(tx, ctx.shop);
    const ids = [...new Set(input.reviewedUserIds)];
    const { rows: users } = await tx.client.query<{ id: string; status: string }>(
      'select id, status from users where shop_id = $1 and id = any($2::uuid[])',
      [shopId, ids],
    );
    if (users.length !== ids.length) throw new ValidationError('reviewedUserIds', ACCESS_REVIEW_MESSAGES.unknownUser);
    const deactivated = users.filter((u) => u.status === 'deactivated').length;
    const counts = { users_reviewed: ids.length, users_deactivated: deactivated };
    const { rows: open } = await tx.client.query<{ id: string; code: string }>(
      'select id, code from access_reviews where shop_id = $1 and done_at is null for update',
      [shopId],
    );
    let code: string;
    if (open[0]) {
      code = open[0].code;
      await tx.client.query(
        `update access_reviews set done_at = $3, done_by = $4, users_reviewed = $5, users_deactivated = $6
          where shop_id = $1 and id = $2`,
        [shopId, open[0].id, ctx.at, ctx.by.id, counts.users_reviewed, counts.users_deactivated],
      );
    } else {
      code = await nextReviewCode(tx.client, ctx.shop);
      await tx.client.query(
        `insert into access_reviews (shop_id, code, due_at, done_at, done_by, users_reviewed, users_deactivated)
         values ($1, $2, $3, $3, $4, $5, $6)`,
        [shopId, code, ctx.at, ctx.by.id, counts.users_reviewed, counts.users_deactivated],
      );
    }
    const nextDue = new Date(ctx.at.getTime() + deps.intervalDays * DAY_MS);
    const created = await insertOpenReview(tx.client, ctx.shop, nextDue);
    if (!created) throw new ApiError('conflict', CHANGED);
    await appendAudit(tx.client, {
      shopId,
      at: ctx.at,
      actor: { kind: 'user', ...ctx.by },
      kind: 'access_review_done',
      entityId: code,
      summary: `Access review ${code} done: ${counts.users_reviewed} reviewed, ${counts.users_deactivated} deactivated`,
      detail: JSON.stringify({
        usersReviewed: counts.users_reviewed,
        usersDeactivated: counts.users_deactivated,
        nextDueAt: nextDue.toISOString(),
        nextReview: created,
      }),
      ref: code,
    });
    return { ok: true };
  };
}
