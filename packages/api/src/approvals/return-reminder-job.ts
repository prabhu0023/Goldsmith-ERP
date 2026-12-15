/**
 * Approval return reminder. When a piece comes back on approval at a different weight,
 * returnApprovalPiece tells the owners and schedules this delayed job APPROVAL_RETURN_REMINDER_MINUTES
 * later (run key: the line id, idempotency key '<memo code>:<tag>:remind'). When it runs it locks the
 * line in the job's transaction: still held and not yet reminded gives the owners one more notice
 * (approval_return_reminder) and sets reminded_at; any other line (the owner accepted or rejected, or
 * it was reminded already, or the job belongs to an earlier hold) is left alone. It happens once and never repeats (assumption, see
 * docs/OPEN-QUESTIONS.md).
 */
import { usersWithRoles } from '../notifications/event-rules.js';
import { createNotifications } from '../notifications/notification-store.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import { writeJobAudit } from '../jobs/job-audit.js';

export const APPROVAL_RETURN_REMINDER_JOB = 'approval-return-reminder';
export const APPROVAL_RETURN_REMINDER_MAX_ATTEMPTS = 3;
const LABEL = 'approval reminder';

export const approvalReturnReminderJob: JobDefinition = {
  name: APPROVAL_RETURN_REMINDER_JOB,
  label: LABEL,
  schedule: { kind: 'delay' },
  maxAttempts: APPROVAL_RETURN_REMINDER_MAX_ATTEMPTS,
  async handler(tx, ctx) {
    const lineId = typeof ctx.payload.approvalPieceId === 'string' ? ctx.payload.approvalPieceId : null;
    if (lineId === null) return;
    const heldAt = typeof ctx.payload.heldAt === 'number' ? ctx.payload.heldAt : null;
    const hold = typeof ctx.payload.hold === 'number' ? ctx.payload.hold : 0;
    const { rows } = await tx.client.query<{ id: string; status: string; held_at: Date | null; reminded_at: Date | null; tag_no: string; code: string }>(
      `select ap.id, ap.status, ap.held_at, ap.reminded_at, p.tag_no, a.code
         from approval_pieces ap
         join approvals a on a.shop_id = ap.shop_id and a.id = ap.approval_id
         join pieces p on p.shop_id = ap.shop_id and p.id = ap.piece_id
        where ap.shop_id = $1 and ap.id = $2
          for update of ap`,
      [ctx.shop.shopId, lineId],
    );
    const line = rows[0];
    if (line?.status !== 'held' || line.reminded_at !== null) return;
    // A reminder left over from an earlier hold of the same line does not speak for the current one.
    if (heldAt !== null && line.held_at?.getTime() !== heldAt) return;
    await createNotifications(tx, ctx.shop, {
      sourceKey: `approval:${line.id}:reminder${hold === 0 ? '' : `:${hold}`}`,
      sourceEventName: 'Held return on approval still waiting for the owner',
      kind: 'approval_return_reminder',
      entityType: 'approval',
      entityId: line.code,
      variables: { tagNo: line.tag_no, memoId: line.code },
      recipients: await usersWithRoles(tx.client, ctx.shop, ['owner']),
      at: ctx.now,
    });
    await tx.client.query('update approval_pieces set reminded_at = $3 where shop_id = $1 and id = $2', [ctx.shop.shopId, line.id, ctx.now]);
    await writeJobAudit(tx.client, ctx.shop, LABEL, {
      kind: 'approval_return_reminded',
      at: ctx.now,
      summary: `Reminder to the owner: ${line.tag_no} on ${line.code} is still held`,
      reference: line.code,
      before: { remindedAt: null },
      after: { remindedAt: ctx.now.toISOString() },
    });
  },
};
