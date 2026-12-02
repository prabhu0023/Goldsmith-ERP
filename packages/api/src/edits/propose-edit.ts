/**
 * Create Edit proposal (EP-25-S2, S3): staff or the owner ask for a new value on one field of an
 * in-stock piece, with a reason. Under the piece's row lock: not stopped (EP-24-S2), in stock,
 * no other open proposal on the piece (section 17 interim rule), a reason of at least three
 * characters, and a value right for its field. The proposal is stored as `proposed` with the
 * session user and the server time, audited `edit_proposed` and announced to the owner and the
 * proposer. The piece itself is not written.
 */
import { type contract, DomainError, EDIT_MESSAGES, MIN_EDIT_REASON, normaliseTagNumber } from '@goldsmith/shared';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { assertPieceNotStopped } from '../parcels/tag-write.js';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { assertInStockForEdit, validateEditValue } from './edit-guards.js';
import { auditValue, changeWords, lockPieceForEdit, OPEN_EDIT_STATUSES, valueColumns, writeEditAudit } from './edit-store.js';
export const proposeEdit: Handler<typeof contract.proposeEdit> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const tagNo = normaliseTagNumber(input.tagNo);
  const piece = await lockPieceForEdit(tx, ctx.shop, tagNo);
  if (!piece) throw new NotFoundError('Piece', tagNo);
  assertPieceNotStopped(piece);
  assertInStockForEdit(piece);
  const open = await tx.client.query(
    'select 1 from piece_edits where shop_id = $1 and piece_id = $2 and status = any($3::text[]) limit 1',
    [shopId, piece.id, OPEN_EDIT_STATUSES],
  );
  if (open.rows.length > 0) throw new DomainError(EDIT_MESSAGES.alreadyOpen(piece.tagNo));
  const reason = input.reason.trim();
  if (reason.length < MIN_EDIT_REASON) throw new ValidationError('reason', EDIT_MESSAGES.reasonNeeded);
  const { before, after } = await validateEditValue(tx, ctx.shop, piece, input.field, input.to);
  const code = await nextCode(tx.client, ctx.shop, { table: 'piece_edits', prefix: 'ED' });
  const row = await insertScoped<{ version: number }>(tx.client, ctx.shop, 'piece_edits', {
    code,
    piece_id: piece.id,
    field: input.field,
    ...valueColumns(before, after),
    reason,
    status: 'proposed',
    proposed_by_id: ctx.by.id,
    proposed_by_name: ctx.by.name,
    proposed_at: ctx.at,
  });
  await writeEditAudit(tx, ctx, {
    kind: 'edit_proposed',
    code,
    tagNo: piece.tagNo,
    summary: `Edit ${code} proposed on ${piece.tagNo}: ${changeWords(input.field, before, after)}`,
    reason,
    before: null,
    after: { field: input.field, from: auditValue(before), to: auditValue(after), reason },
  });
  await emitLiveEvent(tx, ctx.shop, 'edit.proposed', {
    entityId: code,
    entityVersion: row.version,
    at: ctx.at,
    proposerUserId: ctx.by.id,
    payload: { actorUserId: ctx.by.id, status: 'proposed' },
  });
  return { ok: true, id: code };
};
