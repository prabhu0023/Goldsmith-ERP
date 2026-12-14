/**
 * Command Owner decide approval return: the owner answers a piece that came back at a different
 * weight (its line is held). Lock order: the memo, the line, then the piece. The line must be held;
 * the note is trimmed and needs at least 3 characters. Accept: the piece goes back to in_stock
 * (approval_return_accepted, the note is the reason) and the line is returned. Reject: the line
 * goes back to out (the customer still has the piece, staff weigh it again later) and the piece is
 * not touched; the held weighing stays on the line until the next weighing replaces it. Writes
 * approval_return_decided and closes the memo when no line is left out or held.
 */
import { APPROVAL_MESSAGES, type contract, DomainError } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import type { Handler } from '../pipeline/registry.js';
import { updatePieceState } from '../stock/update-piece-state.js';
import { closeIfSettled, emitApprovalMoved, loadApprovalForUpdate, lockLine } from './approval-store.js';
const NOTE_MIN = 3;
export const ownerDecideApprovalReturn: Handler<typeof contract.ownerDecideApprovalReturn> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const memo = await loadApprovalForUpdate(tx, ctx.shop, input.approvalId);
  const line = await lockLine(tx, ctx.shop, memo.id, input.tagNo);
  if (!line) throw new DomainError(APPROVAL_MESSAGES.notOnMemo(input.tagNo.trim()));
  if (line.status !== 'held') throw new DomainError(APPROVAL_MESSAGES.notHeld(line.tag_no));
  const note = input.note.trim();
  if (note.length < NOTE_MIN) throw new DomainError(APPROVAL_MESSAGES.decisionNote);
  const accept = input.decision === 'accept';
  if (accept) await updatePieceState(tx, ctx, { tagNos: [line.tag_no], to: 'in_stock', operation: 'approval_return_accepted', reason: note });
  await tx.client.query(
    `update approval_pieces
        set status = $3, decision = $4, decided_by = $5, decided_at = $6, decision_note = $7,
            returned_at = $8, returned_by = $9
      where shop_id = $1 and id = $2`,
    [
      shopId,
      line.id,
      accept ? 'returned' : 'out',
      accept ? 'accepted' : 'rejected',
      ctx.by.id,
      ctx.at,
      note,
      accept ? ctx.at : null,
      accept ? ctx.by.id : null,
    ],
  );
  await appendAudit(tx.client, {
    shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'approval_return_decided',
    entityId: memo.code,
    ref: line.tag_no,
    summary: accept
      ? `${line.tag_no} accepted back into stock on ${memo.code}`
      : `${line.tag_no} not accepted on ${memo.code}: it stays with the customer`,
    reason: note,
    before: { lineStatus: 'held' },
    after: { lineStatus: accept ? 'returned' : 'out', decision: accept ? 'accepted' : 'rejected' },
  });
  const closed = await closeIfSettled(tx, ctx, memo);
  await emitApprovalMoved(tx, ctx, line.tag_no);
  return { ok: true, closed };
};
