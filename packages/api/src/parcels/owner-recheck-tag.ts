/**
 * Owner Re-check tag (EP-23-S10): the owner points to one tag of a stopped parcel to be saved
 * again. At the parcel's version, with no raised problem open, the parcel stays `stopped` with
 * `resolution` `rechecking` and that piece as `recheck_piece_id`; the piece goes back to `draft`
 * and its check row is removed, the other pieces stay with the owner. Update Tag then accepts a
 * save of that piece only, and the save reopens or stops the parcel again (`syncParcelVerdict`).
 * "Tag saved on a shared parcel" tells the staff screens which tag reopened.
 */
import { type contract, DomainError, MATCH_MESSAGES, notInParcelMessage } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
import { moveParcelPieces } from './move-parcel-pieces.js';
import { assertParcelVersion, lockParcel } from './parcel-store.js';
import { assertNoOpenProblem } from './parcel-verdict.js';
import { assertPieceNotStopped, lockPiece } from './tag-write.js';
export const ownerRecheckTag: Handler<typeof contract.ownerRecheckTag> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  if (parcel.status !== 'stopped') throw new DomainError(MATCH_MESSAGES.onlyStoppedRecheck);
  // Sent back: the parcel is with the karigar until his next hand-over resets it.
  if (parcel.resolution === 'sent_back') throw new DomainError(MATCH_MESSAGES.sentBack);
  await assertNoOpenProblem(tx, ctx, parcel.id);
  assertParcelVersion(parcel, input.version);
  const piece = await lockPiece(tx, ctx, input.tagNo);
  assertPieceNotStopped(piece);
  if (piece === null || piece.parcel_id !== parcel.id) throw new DomainError(notInParcelMessage(input.tagNo));
  await tx.client.query(`update parcels set resolution = 'rechecking', recheck_piece_id = $3 where shop_id = $1 and id = $2`, [
    shopId,
    parcel.id,
    piece.id,
  ]);
  await moveParcelPieces(tx, ctx, { parcel, from: ['with_owner'], to: 'draft', operation: 'parcel_recheck', onlyPieceId: piece.id });
  const cleared = await tx.client.query('delete from parcel_qc_ticks where shop_id = $1 and parcel_id = $2 and piece_id = $3', [
    shopId,
    parcel.id,
    piece.id,
  ]);
  await auditChange(tx, ctx, {
    kind: 'tag_recheck_requested',
    entityId: piece.tag_no,
    ref: parcel.code,
    summary: `Tag ${piece.tag_no} reopened for a re-check on stopped parcel ${parcel.code}`,
    before: { resolution: parcel.resolution, status: piece.status, checked: (cleared.rowCount ?? 0) > 0 },
    // Keys ending in G hold integer units of 0.0001 g (isWeightKey).
    after: { resolution: 'rechecking', status: 'draft', checked: false, grossG: Number(piece.gross_units), stoneG: Number(piece.stone_units) },
  });
  const { rows } = await tx.client.query<{ version: number }>('select version from pieces where shop_id = $1 and id = $2', [shopId, piece.id]);
  await emitLiveEvent(tx, ctx.shop, 'tag.saved', {
    entityId: piece.tag_no,
    entityVersion: rows[0].version,
    at: ctx.at,
    actorUserId: ctx.by.id,
    parcelId: parcel.code,
  });
  return { ok: true };
};
