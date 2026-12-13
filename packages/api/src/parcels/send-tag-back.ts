/**
 * Send Tag back (EP-21-S9): a checker (the Owner or a staff member with QC on, as for the check itself; other staff are refused with
 * PARCEL_MESSAGES.qcNotAllowed before anything is read) asks for a draft piece of an open parcel to be weighed
 * again. At the piece's version, it names who asked, when and why (trimmed, up to 300 characters,
 * or none), removes the piece's check row, and tells whoever has the parcel open through "Tag
 * saved on a shared parcel". The audit entry keeps whether it was checked and the named tagger.
 * No notice goes to the tagger (FU-EP21-08).
 */
import { type contract, DomainError, PARCEL_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
import { mayDoQc } from '../users/qc-access.js';
import { assertParcelOpen, lockParcel } from './parcel-store.js';
import { assertDraftOfParcel, assertPieceNotStopped, assertPieceVersion, lockPiece } from './tag-write.js';
export const sendTagBack: Handler<typeof contract.sendTagBack> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  if (!(await mayDoQc(tx.client, shopId, ctx.by.id))) throw new DomainError(PARCEL_MESSAGES.qcNotAllowed);
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  assertParcelOpen(parcel);
  const piece = await lockPiece(tx, ctx, input.tagNo);
  assertPieceNotStopped(piece);
  assertDraftOfParcel(piece, parcel, input.tagNo);
  assertPieceVersion(piece, input.version);
  const reason = input.reason ? input.reason : null;
  const cleared = await tx.client.query('delete from parcel_qc_ticks where shop_id = $1 and parcel_id = $2 and piece_id = $3', [
    shopId,
    parcel.id,
    piece.id,
  ]);
  const { rows } = await tx.client.query<{ version: number }>(
    `update pieces set retag_requested_by = $3, retag_requested_by_name = $4, retag_requested_at = $5, retag_reason = $6
      where shop_id = $1 and id = $2 returning version`,
    [shopId, piece.id, ctx.by.id, ctx.by.name, ctx.at, reason],
  );
  await auditChange(tx, ctx, {
    kind: 'tag_sent_back',
    entityId: piece.tag_no,
    ref: parcel.code,
    summary: `Tag ${piece.tag_no} sent back to ${piece.tagged_by_name ?? 'its tagger'} on parcel ${parcel.code}`,
    reason,
    before: { checked: (cleared.rowCount ?? 0) > 0, retagRequestedBy: null },
    after: { checked: false, retagRequestedBy: ctx.by.name, reason, taggedBy: piece.tagged_by_name },
  });
  await emitLiveEvent(tx, ctx.shop, 'tag.saved', {
    entityId: piece.tag_no,
    entityVersion: rows[0].version,
    at: ctx.at,
    actorUserId: ctx.by.id,
    parcelId: parcel.code,
  });
  return { ok: true };
};
