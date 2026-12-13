/**
 * Update Tag (EP-21-S9 AC3, S13 AC4, S14 AC2): save a draft piece of the parcel again, at its
 * version, with every check of a new tag (its own place on the manifest not counted twice). Any
 * save clears the piece's check row (FR-21-11) and its send-back. Photos still in the list stay,
 * new ones are attached after them and the ones left out are detached; no list leaves them as
 * they are.
 *
 * On a stopped parcel only the piece the owner asked to re-check may be saved (`resolution`
 * `rechecking`); that save writes `tag_rechecked` and clears `resolution` and `recheck_piece_id`,
 * leaving the status to EP-23's verdict (FU-EP21-04). Every other save writes `tag_saved`, with
 * `checkCleared` when a check row was removed. The verdict is stored again in the same transaction:
 * a re-tag that leaves an open parcel mismatched stops it, and the re-check save reopens the parcel
 * or stops it again (EP-23-S7, S10, `syncParcelVerdict`). A stopped piece, or the re-check save
 * while a raised problem is open on the parcel, is refused (EP-24-S2).
 */
import { type contract, DomainError, PARCEL_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
import { replacePieceInclusions } from '../reference/piece-inclusions.js';
import { assertParcelOpen, lockParcel, recomputeStage } from './parcel-store.js';
import { hasOpenProblem, syncParcelVerdict } from './parcel-verdict.js';
import {
  assertDraftOfParcel,
  assertPieceNotStopped,
  assertPieceVersion,
  attachPhotos,
  checkNewPhotos,
  checkTag,
  detachPhoto,
  lockPiece,
  piecePhotos,
  scaleCodeOf,
  stonesForAudit,
  tagAuditValues,
  tagColumns,
  trayNoOf,
  withTagIndexes,
} from './tag-write.js';
export const updateTag: Handler<typeof contract.updateTag> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  const piece = await lockPiece(tx, ctx, input.tagNo);
  assertPieceNotStopped(piece);
  assertParcelOpen(parcel, { pieceId: piece?.id });
  assertDraftOfParcel(piece, parcel, input.tagNo);
  assertPieceVersion(piece, input.version);
  const recheck = parcel.status === 'stopped';
  // A raised problem freezes the re-check too (EP-24-S2): only the owner's clear reopens it.
  if (recheck && (await hasOpenProblem(tx, ctx, parcel.id))) throw new DomainError(PARCEL_MESSAGES.stopped);
  const tag = await checkTag(tx, ctx, parcel, input, piece);
  // Photos: keep those still listed, attach the new ones after them, detach the rest.
  const photosBefore = await piecePhotos(tx, ctx, piece.id);
  const wanted = input.photoFileIds ?? photosBefore.map((p) => p.file);
  const added = await checkNewPhotos(
    tx,
    ctx,
    wanted.filter((code) => !photosBefore.some((p) => p.file === code)),
  );
  const stonesBefore = input.inclusions === undefined ? undefined : await stonesForAudit(tx, piece.id);
  const before = tagAuditValues(piece, {
    grossUnits: Number(piece.gross_units),
    stoneUnits: Number(piece.stone_units),
    ...(stonesBefore === undefined ? {} : { stones: stonesBefore }),
    ...(input.waxG === undefined ? {} : { waxUnits: piece.wax_units === null ? null : Number(piece.wax_units) }),
    scaleCode: await scaleCodeOf(tx, ctx, piece.scale_id),
    trayNo: await trayNoOf(tx, ctx, parcel.id, piece.tray_weighing_id),
    photoFileIds: photosBefore.map((p) => p.file),
  });
  const updated = await withTagIndexes(tx, ctx, tag, async () => {
    const columns = {
      ...tagColumns(tag, input),
      retag_requested_by: null,
      retag_requested_by_name: null,
      retag_requested_at: null,
      retag_reason: null,
    };
    const names = Object.keys(columns);
    const { rows } = await tx.client.query<{ version: number }>(
      `update pieces set ${names.map((c, i) => `${c} = $${i + 3}`).join(', ')} where shop_id = $1 and id = $2 returning version`,
      [shopId, piece.id, ...Object.values(columns)],
    );
    return rows[0];
  });
  const cleared = await tx.client.query('delete from parcel_qc_ticks where shop_id = $1 and parcel_id = $2 and piece_id = $3', [
    shopId,
    parcel.id,
    piece.id,
  ]);
  if (input.inclusions !== undefined) await replacePieceInclusions(tx, ctx.shop, piece.id, input.inclusions);
  for (const p of photosBefore) if (!wanted.includes(p.file)) await detachPhoto(tx, ctx, p.attachment);
  await attachPhotos(tx, ctx, tag.tagNo, added);
  if (recheck) {
    await tx.client.query('update parcels set resolution = null, recheck_piece_id = null where shop_id = $1 and id = $2', [
      shopId,
      parcel.id,
    ]);
  }
  await recomputeStage(tx, ctx, parcel);
  await syncParcelVerdict(tx, ctx, parcel, { recheckSave: recheck });
  const checkCleared = (cleared.rowCount ?? 0) > 0;
  await auditChange(tx, ctx, {
    kind: recheck ? 'tag_rechecked' : 'tag_saved',
    entityId: tag.tagNo,
    ref: parcel.code,
    summary: recheck
      ? `Tag ${tag.tagNo} re-checked on stopped parcel ${parcel.code}`
      : `Tag ${tag.tagNo} saved again on parcel ${parcel.code}${checkCleared ? '; its check was cleared' : ''}`,
    before: { ...before, checked: checkCleared, ...(recheck ? { resolution: parcel.resolution } : {}) },
    after: {
      ...tagAuditValues(tag, {
        grossUnits: input.grossG,
        stoneUnits: input.stoneG,
        scaleCode: input.scaleId,
        trayNo: tag.trayNo,
        photoFileIds: [...photosBefore.map((p) => p.file).filter((code) => wanted.includes(code)), ...added.map((f) => f.code)],
        ...(input.inclusions === undefined
          ? {}
          : { stones: input.inclusions.map((s) => ({ typeId: s.inclusionTypeId, weightUnits: s.weightG })) }),
        ...(input.waxG === undefined ? {} : { waxUnits: input.waxG }),
      }),
      checked: false,
      ...(checkCleared ? { checkCleared: true } : {}),
      ...(recheck ? { resolution: null } : {}),
    },
  });
  await emitLiveEvent(tx, ctx.shop, 'tag.saved', {
    entityId: tag.tagNo,
    entityVersion: updated.version,
    at: ctx.at,
    actorUserId: ctx.by.id,
    parcelId: parcel.code,
  });
  return { ok: true };
};
