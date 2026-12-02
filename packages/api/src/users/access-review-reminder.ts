/**
 * The access review reminder (EP-39-S12 AC4), daily at 09:00 Asia/Kolkata, per shop:
 *   - no open review yet (the job's first run, which is when the review "goes live"): open one,
 *     due the review interval from now;
 *   - the open review is due at or before now and its owners were not yet reminded: create an
 *     `access_review_due` notice for every owner (sourceKey `access_review:<code>`, so a retried
 *     run adds nothing) and set reminded_at, so each review is reminded once.
 * It writes no audit entry: it schedules the next review row and creates notifications only.
 */
import type { JobDefinition } from '../jobs/job-definition.js';
import { usersWithRoles } from '../notifications/event-rules.js';
import { createNotifications } from '../notifications/notification-store.js';
import { DAY_MS, insertOpenReview } from './access-review-store.js';

export const ACCESS_REVIEW_REMINDER_JOB = 'access-review-reminder';

export interface AccessReviewReminderDeps {
  intervalDays: number;
}

export function accessReviewReminderJob(deps: AccessReviewReminderDeps): JobDefinition {
  return {
    name: ACCESS_REVIEW_REMINDER_JOB,
    label: 'access review reminder',
    schedule: { kind: 'daily', hour: 9, minute: 0 },
    maxAttempts: 3,
    async handler(tx, ctx) {
      const { rows } = await tx.client.query<{ id: string; code: string; due_at: Date; reminded_at: Date | null }>(
        'select id, code, due_at, reminded_at from access_reviews where shop_id = $1 and done_at is null for update',
        [ctx.shop.shopId],
      );
      const open = rows[0];
      if (!open) {
        await insertOpenReview(tx.client, ctx.shop, new Date(ctx.now.getTime() + deps.intervalDays * DAY_MS));
        return;
      }
      if (open.reminded_at !== null || open.due_at.getTime() > ctx.now.getTime()) return;
      await createNotifications(tx, ctx.shop, {
        sourceKey: `access_review:${open.code}`,
        sourceEventName: 'Access review due',
        kind: 'access_review_due',
        entityType: 'access_review',
        entityId: open.code,
        variables: {},
        recipients: await usersWithRoles(tx.client, ctx.shop, ['owner']),
        at: ctx.now,
      });
      await tx.client.query('update access_reviews set reminded_at = $3 where shop_id = $1 and id = $2', [
        ctx.shop.shopId,
        open.id,
        ctx.now,
      ]);
    },
  };
}
