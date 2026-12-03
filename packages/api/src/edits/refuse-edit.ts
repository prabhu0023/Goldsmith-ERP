/**
 * Update Refuse edit (EP-25-S10, S1 AC4): the owner closes a `proposed` or `token_sent` proposal
 * without a token. Under the edit's row lock: a decided proposal is refused with "This proposal
 * has already been decided.", then the version the caller read is checked. The proposal becomes
 * `refused` with the owner as decider, the server time and the optional reason; an unused token is
 * marked used (`refused`) so it can never apply. The piece keeps its value. Audited
 * `edit_refused` and announced to the owner and the proposer.
 */
import { type contract, DomainError, EDIT_MESSAGES } from '@goldsmith/shared';
import { StaleWriteError } from '../db/versioned.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
import { auditValue, burnOpenTokens, changeWords, lockEdit, OPEN_EDIT_STATUSES, storedValue, writeEditAudit } from './edit-store.js';
export const refuseEdit: Handler<typeof contract.refuseEdit> = async (tx, ctx, input) => {
  const edit = await lockEdit(tx, ctx.shop, input.editId);
  if (!OPEN_EDIT_STATUSES.includes(edit.status)) throw new DomainError(EDIT_MESSAGES.alreadyDecided);
  if (input.version !== undefined && input.version !== edit.version) throw new StaleWriteError('PieceEdit', edit.code, input.version);
  const reason = input.reason?.trim() ? input.reason.trim() : null;
  const { rows } = await tx.client.query<{ version: number }>(
    `update piece_edits set status = 'refused', decided_by_id = $3, decided_by_name = $4, decided_at = $5, refuse_reason = $6
      where shop_id = $1 and id = $2 returning version`,
    [ctx.shop.shopId, edit.id, ctx.by.id, ctx.by.name, ctx.at, reason],
  );
  await burnOpenTokens(tx, ctx.shop, [edit.id], 'refused', ctx.at);
  const before = storedValue(edit, 'before');
  const after = storedValue(edit, 'after');
  await writeEditAudit(tx, ctx, {
    kind: 'edit_refused',
    code: edit.code,
    tagNo: edit.tag_no,
    summary: `Edit ${edit.code} on ${edit.tag_no} refused: ${changeWords(edit.field, before, after)}`,
    reason,
    before: { status: edit.status },
    after: { status: 'refused', field: edit.field, from: auditValue(before), to: auditValue(after), proposer: edit.proposed_by_name },
  });
  await emitLiveEvent(tx, ctx.shop, 'edit.proposed', {
    entityId: edit.code,
    entityVersion: rows[0].version,
    at: ctx.at,
    proposerUserId: edit.proposed_by_id,
    payload: { actorUserId: ctx.by.id, status: 'refused' },
  });
  return { ok: true };
};
