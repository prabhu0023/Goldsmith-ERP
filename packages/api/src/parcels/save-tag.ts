/**
 * Save Tag (EP-21-S5, S6, S7): one new `draft` piece on the parcel with its own weights, in one
 * transaction with its photos, the parcel's stage, the audit entry and the "Tag saved on a shared
 * parcel" event. The parcel row is locked first, so two saves at once are checked one after the
 * other: the loser of two saves of the last item of a kind gets the count sentence, the loser of
 * two saves of one tag number "<tag> is already used on another piece.". A new tag on a stopped
 * parcel is always refused, even during an owner's re-check (S13 AC4). Who tagged, when, the job
 * and the karigar come from the server and the parcel. A create: the Idempotency-Key answers a
 * repeat with the same tag number. The server's verdict is stored on the parcel in the same
 * transaction, and the save that leaves it mismatched stops it (EP-23-S2, S7, `syncParcelVerdict`).
 */
import type { contract } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { insertScoped } from '../db/shop-context.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
import { replacePieceInclusions } from '../reference/piece-inclusions.js';
import { assertParcelOpen, lockParcel, recomputeStage } from './parcel-store.js';
import { syncParcelVerdict } from './parcel-verdict.js';
import { attachPhotos, checkNewPhotos, checkTag, tagAuditValues, tagColumns, withTagIndexes } from './tag-write.js';
export const saveTag: Handler<typeof contract.saveTag> = async (tx, ctx, input) => {
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  assertParcelOpen(parcel);
  const tag = await checkTag(tx, ctx, parcel, input, null);
  const photos = await checkNewPhotos(tx, ctx, input.photoFileIds ?? []);
  const piece = await withTagIndexes(tx, ctx, tag, () =>
    insertScoped<{ id: string; version: number }>(tx.client, ctx.shop, 'pieces', {
      tag_no: tag.tagNo,
      ...tagColumns(tag, input),
      status: 'draft',
      parcel_id: parcel.id,
      job_id: parcel.job_id,
      made_by_id: parcel.karigar_id,
      tagged_by: ctx.by.id,
      tagged_by_name: ctx.by.name,
      tagged_at: ctx.at,
    }),
  );
  await attachPhotos(tx, ctx, tag.tagNo, photos);
  if (input.inclusions !== undefined) await replacePieceInclusions(tx, ctx.shop, piece.id, input.inclusions);
  const { stage } = await recomputeStage(tx, ctx, parcel);
  await syncParcelVerdict(tx, ctx, parcel);
  await auditChange(tx, ctx, {
    kind: 'tag_saved',
    entityId: tag.tagNo,
    ref: parcel.code,
    summary: `Tag ${tag.tagNo} saved on parcel ${parcel.code}: ${tag.kind}`,
    before: null,
    after: {
      ...tagAuditValues(tag, {
        grossUnits: input.grossG,
        stoneUnits: input.stoneG,
        scaleCode: input.scaleId,
        trayNo: tag.trayNo,
        photoFileIds: photos.map((p) => p.code),
        ...(input.inclusions === undefined
          ? {}
          : { stones: input.inclusions.map((s) => ({ typeId: s.inclusionTypeId, weightUnits: s.weightG })) }),
        ...(input.waxG === undefined ? {} : { waxUnits: input.waxG }),
      }),
      status: 'draft',
      stage,
    },
  });
  await emitLiveEvent(tx, ctx.shop, 'tag.saved', {
    entityId: tag.tagNo,
    entityVersion: piece.version,
    at: ctx.at,
    actorUserId: ctx.by.id,
    parcelId: parcel.code,
  });
  return { ok: true, id: tag.tagNo };
};
