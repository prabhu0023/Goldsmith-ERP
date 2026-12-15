/**
 * Return Approval Piece: a piece comes back from the customer and is weighed at the counter. Lock
 * order: the memo, the piece's line, then the piece (updatePieceState). The line must be out: a
 * held line waits for the owner, a returned or sold one is settled, a tag not on the memo is
 * refused. The scale must be registered and active (checkWeighingScale). The weighed gross is
 * compared with the gross when the piece went out by the parcel gate's rule (compareReturnWeight:
 * half a step per weighing, the readability of this scale plus the one the piece was tagged on).
 * A match puts the piece back in stock (approval_returned) and records the line returned; a
 * difference holds the line, leaves the piece on approval and records the weighing for the owner,
 * who decides with ownerDecideApprovalReturn. Both close the memo when no line is left out or held.
 * A weighing after the owner rejected a held return clears that decision and the reminder mark, so a second hold is told and reminded again. A hold tells the owners
 * (approval_return_mismatch, no customer name) and schedules one reminder APPROVAL_RETURN_REMINDER_MINUTES
 * later (return-reminder-job.ts) in the same transaction.
 */
import {
  APPROVAL_MESSAGES,
  APPROVAL_RETURN_REMINDER_MINUTES,
  compareReturnWeight,
  type contract,
  DomainError,
  unitsToGrams,
} from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { scheduleJob } from '../jobs/job-store.js';
import { usersWithRoles } from '../notifications/event-rules.js';
import { createNotifications } from '../notifications/notification-store.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { checkWeighingScale } from '../scales/check-weighing-scale.js';
import { updatePieceState } from '../stock/update-piece-state.js';
import { closeIfSettled, emitApprovalMoved, lineRefusal, loadApprovalForUpdate, lockLine } from './approval-store.js';
import { APPROVAL_RETURN_REMINDER_JOB, APPROVAL_RETURN_REMINDER_MAX_ATTEMPTS } from './return-reminder-job.js';
export const returnApprovalPiece: Handler<typeof contract.returnApprovalPiece> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const memo = await loadApprovalForUpdate(tx, ctx.shop, input.approvalId);
  const line = await lockLine(tx, ctx.shop, memo.id, input.tagNo);
  if (!line) throw new DomainError(APPROVAL_MESSAGES.notOnMemo(input.tagNo.trim()));
  const refusal = lineRefusal(line.tag_no, line.status);
  if (refusal) throw new DomainError(refusal);
  const weighed = input.grossG;
  const scale = await checkWeighingScale(tx, ctx, input.scaleId, weighed);
  const { rows: tagScale } = await tx.client.query<{ readability_units: string | null }>(
    `select s.readability_units::text as readability_units from pieces p
       left join scales s on s.shop_id = p.shop_id and s.id = p.scale_id
      where p.shop_id = $1 and p.id = $2`,
    [shopId, line.piece_id],
  );
  if (!tagScale[0]) throw new NotFoundError('Piece', line.tag_no);
  const tagGross = Number(line.gross_units);
  const outcome = compareReturnWeight({
    tagGrossUnits: tagGross,
    weighedGrossUnits: weighed,
    returnReadabilityUnits: scale.readabilityUnits,
    tagReadabilityUnits: tagScale[0].readability_units === null ? null : Number(tagScale[0].readability_units),
  });
  const actor = { kind: 'user' as const, ...ctx.by };
  if (outcome.matches) {
    await updatePieceState(tx, ctx, { tagNos: [line.tag_no], to: 'in_stock', operation: 'approval_returned' });
    await tx.client.query(
      `update approval_pieces
          set status = 'returned', returned_at = $3, returned_by = $4,
              decision = null, decided_by = null, decided_at = null, decision_note = null
        where shop_id = $1 and id = $2`,
      [shopId, line.id, ctx.at, ctx.by.id],
    );
    await appendAudit(tx.client, {
      shopId,
      at: ctx.at,
      actor,
      kind: 'approval_piece_returned',
      entityId: memo.code,
      ref: line.tag_no,
      summary: `${line.tag_no} returned to the store on ${memo.code}`,
      before: { lineStatus: 'out', grossG: tagGross },
      after: { lineStatus: 'returned', grossG: weighed, scale: input.scaleId },
    });
  } else {
    await tx.client.query(
      `update approval_pieces
          set status = 'held', held_at = $3, held_gross_units = $4, held_gap_units = $5, held_scale_id = $6, held_by = $7,
              reminded_at = null, decision = null, decided_by = null, decided_at = null, decision_note = null
        where shop_id = $1 and id = $2`,
      [shopId, line.id, ctx.at, weighed, outcome.gapUnits, scale.scaleUuid, ctx.by.id],
    );
    // A line the owner rejected can be held again: each hold gets its own notice and reminder.
    const { rows: earlier } = await tx.client.query<{ n: number }>(
      `select count(distinct source_key)::int as n from notifications where shop_id = $1 and source_key like $2`,
      [shopId, `approval:${line.id}:mismatch%`],
    );
    const hold = earlier[0]?.n ?? 0;
    const suffix = hold === 0 ? '' : `:${hold}`;
    await appendAudit(tx.client, {
      shopId,
      at: ctx.at,
      actor,
      kind: 'approval_return_mismatch',
      entityId: memo.code,
      ref: line.tag_no,
      summary: `${line.tag_no} came back on ${memo.code} at a different weight (${unitsToGrams(outcome.gapUnits)} g)`,
      before: { lineStatus: 'out', grossG: tagGross },
      after: { lineStatus: 'held', grossG: weighed, gapG: outcome.gapUnits, scale: input.scaleId },
    });
    await createNotifications(tx, ctx.shop, {
      sourceKey: `approval:${line.id}:mismatch${suffix}`,
      sourceEventName: 'Piece came back on approval with a different weight',
      kind: 'approval_return_mismatch',
      entityType: 'approval',
      entityId: memo.code,
      variables: {
        tagNo: line.tag_no,
        memoId: memo.code,
        gapMg: Math.abs(outcome.gapUnits),
        direction: weighed > tagGross ? 'over' : 'short',
      },
      recipients: await usersWithRoles(tx.client, ctx.shop, ['owner']),
      at: ctx.at,
    });
    await scheduleJob(tx.client, ctx.shop, {
      jobName: APPROVAL_RETURN_REMINDER_JOB,
      runKey: `${line.id}${suffix}`,
      dueAt: new Date(ctx.at.getTime() + APPROVAL_RETURN_REMINDER_MINUTES * 60_000),
      maxAttempts: APPROVAL_RETURN_REMINDER_MAX_ATTEMPTS,
      now: ctx.at,
      payload: { approvalPieceId: line.id, heldAt: ctx.at.getTime(), hold },
      idempotencyKey: `${memo.code}:${line.tag_no}:remind${suffix}`,
    });
  }
  const closed = await closeIfSettled(tx, ctx, memo);
  await emitApprovalMoved(tx, ctx, line.tag_no);
  return { ok: true, outcome: outcome.matches ? 'returned' : 'held', gapG: unitsToGrams(outcome.gapUnits), closed };
};
