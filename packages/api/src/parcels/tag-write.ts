/**
 * The checks and writes a tag save and a re-tag share (EP-21-S5, S6, S7), run inside the
 * operation's transaction with the parcel row already locked, so the kind count and the tag
 * number are checked against every save that committed before this one:
 *
 *   1. the parcel has a weighing ("Weigh the parcel before tagging.");
 *   2. the piece's own fields (checkTagInput, integer units) and its scale (registered, active);
 *   3. kind, purity and style are active list entries (a retired one the piece holds stays valid,
 *      and so does a retired kind the parcel's manifest lists);
 *   4. the kind is on the manifest and has room left (the re-tagged piece itself not counted);
 *   5. the tag number and the HUID are on no other piece (EP-15-S7, S8);
 *   6. the tray, when the parcel was weighed in trays, is one of its weighings.
 *
 * Photos must be images the caller uploaded that are on no record yet (S7).
 */
import {
  checkTagInput,
  DomainError,
  kindFullMessage,
  kindNotOnListMessage,
  normaliseTagNumber,
  notInParcelMessage,
  type OperationArgs,
  PARCEL_MESSAGES,
  PROBLEM_MESSAGES,
  REFERENCE_MESSAGES,
} from '@goldsmith/shared';
import { StaleWriteError } from '../db/versioned.js';
import { attach, detach } from '../files/attachments.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { readPieceInclusions } from '../reference/piece-inclusions.js';
import { assertActiveReferences, resolveReference } from '../reference/reference-store.js';
import { assertHuidFree, assertTagNumberFree, withHuidUniqueViolations, withTagUniqueViolations } from '../reference/tag-checks.js';
import { checkWeighingScale } from '../scales/check-weighing-scale.js';
import { type LockedParcel, parcelCounts } from './parcel-store.js';
export type TagInput = OperationArgs<'saveTag'>;
/** A piece row as a re-tag, check or send-back reads it. */
export interface PieceRow {
  id: string;
  tag_no: string;
  parcel_id: string | null;
  status: string;
  name: string;
  kind: string | null;
  category_id: string | null;
  sub_type_id: string | null;
  purity: string | null;
  purity_id: string | null;
  style: string | null;
  style_id: string | null;
  collection: string | null;
  size: string | null;
  huid: string | null;
  stone_count: number | null;
  gross_units: number;
  stone_units: number;
  wax_units: number | null;
  scale_id: string | null;
  tray_weighing_id: string | null;
  tagged_by_name: string | null;
  note: string | null;
  version: number;
  retag_requested_at: Date | null;
}
/**
 * The piece with this tag number on the parcel, locked `for update`, or null when no piece of the
 * shop has it. The caller decides what a piece of another parcel, or one past draft, answers.
 */
export async function lockPiece(tx: Tx, ctx: OperationCtx, tagNo: string): Promise<PieceRow | null> {
  const { rows } = await tx.client.query<PieceRow>(
    `select id, tag_no, parcel_id, status, name, kind, category_id, sub_type_id, purity, purity_id, style, style_id, collection, size, huid,
            stone_count, gross_units, stone_units, wax_units, scale_id, tray_weighing_id, tagged_by_name, note, version,
            retag_requested_at
       from pieces where shop_id = $1 and tag_no = $2 for update`,
    [ctx.shop.shopId, normaliseTagNumber(tagNo)],
  );
  return rows[0] ?? null;
}
/** Refuse a piece that is not a draft of this parcel ("<tag> is not in this parcel."). */
export function assertDraftOfParcel(piece: PieceRow | null, parcel: LockedParcel, tagNo: string): asserts piece is PieceRow {
  if (piece === null || piece.parcel_id !== parcel.id || piece.status !== 'draft') {
    throw new DomainError(notInParcelMessage(normaliseTagNumber(tagNo)));
  }
}
/** Refuse a stopped piece (EP-24-S2 AC3): "This piece is stopped. Only the owner can start it again.". */
export function assertPieceNotStopped(piece: Pick<PieceRow, 'status'> | null): void {
  if (piece?.status === 'stopped') throw new DomainError(PROBLEM_MESSAGES.stopped.piece);
}
export function assertPieceVersion(piece: PieceRow, expectedVersion: number): void {
  if (piece.version !== expectedVersion) throw new StaleWriteError('Piece', piece.tag_no, expectedVersion);
}
/** The values a checked tag is stored with. */
export interface CheckedTag {
  tagNo: string;
  name: string;
  categoryId: string;
  subTypeId: string | null;
  kind: string;
  purityId: string | null;
  purity: string | null;
  styleId: string | null;
  style: string | null;
  huid: string | null;
  scaleUuid: string;
  trayWeighingId: string | null;
  trayNo: number | null;
}
/**
 * The stones listed by type (the slip's lines) are one row per kind, and their total plus the wax
 * weight is the piece's stone weight: a lump figure that differs would take gold the slip never listed.
 */
function checkStoneLines(input: TagInput): void {
  if (input.inclusions === undefined) return;
  const seen = new Set<string>();
  let total = 0;
  for (const [i, row] of input.inclusions.entries()) {
    if (seen.has(row.inclusionTypeId)) throw new ValidationError(`inclusions.${i}.inclusionTypeId`, PARCEL_MESSAGES.stoneTypeTwice);
    seen.add(row.inclusionTypeId);
    total += row.weightG;
  }
  total += input.waxG ?? 0;
  if (total !== input.stoneG) throw new ValidationError('stoneG', PARCEL_MESSAGES.stonesTotalMismatch);
}
/**
 * The sub-type's uuid, or null when none was sent (a re-tag without one clears it). It must belong
 * to the chosen category and be active; a retired one stays valid only on the piece that holds it.
 */
async function checkSubType(tx: Tx, ctx: OperationCtx, categoryId: string, code: string | undefined, heldId: string | null | undefined): Promise<string | null> {
  if (code === undefined) return null;
  const { rows } = await tx.client.query<{ id: string; name: string; status: string; category_id: string }>(
    'select id, name, status, category_id from category_sub_types where shop_id = $1 and code = $2 for share',
    [ctx.shop.shopId, code],
  );
  const row = rows[0];
  if (!row) throw new ValidationError('subTypeId', REFERENCE_MESSAGES.unknown('sub-type'));
  if (row.category_id !== categoryId) throw new ValidationError('subTypeId', REFERENCE_MESSAGES.subTypeNotOfCategory);
  if (row.status !== 'active' && row.id !== heldId) throw new ValidationError('subTypeId', REFERENCE_MESSAGES.retired(row.name, 'sub-type'));
  return row.id;
}
/** Run every tag check of the module comment; `existing` is the piece being re-tagged, if any. */
export async function checkTag(tx: Tx, ctx: OperationCtx, parcel: LockedParcel, input: TagInput, existing: PieceRow | null): Promise<CheckedTag> {
  const shopId = ctx.shop.shopId;
  const counts = await parcelCounts(tx, ctx, parcel.id);
  if (counts.weighings === 0) throw new DomainError(PARCEL_MESSAGES.weighBeforeTagging);
  const refusal = checkTagInput({
    tagNo: input.tagNo,
    name: input.name,
    grossUnits: input.grossG,
    stoneUnits: input.stoneG,
    scaleId: input.scaleId,
  });
  if (refusal !== null) throw new DomainError(refusal);
  checkStoneLines(input);
  let scaleUuid: string;
  try {
    ({ scaleUuid } = await checkWeighingScale(tx, ctx, input.scaleId, input.grossG));
  } catch (err) {
    if (err instanceof ValidationError) throw new ValidationError('scaleId', PARCEL_MESSAGES.pickPieceScale);
    throw err;
  }
  // A kind the owner retired after the parcel was listed stays valid for this parcel: its manifest holds it.
  const { rows: onManifest } = await tx.client.query<{ id: string }>(
    `select c.id from categories c join parcel_manifest_rows r on r.shop_id = c.shop_id and r.category_id = c.id
      where c.shop_id = $1 and c.code = $2 and r.parcel_id = $3 limit 1`,
    [shopId, input.kindId, parcel.id],
  );
  const categoryId = await resolveReference(tx, ctx.shop, 'categories', input.kindId, {
    field: 'kindId',
    existingId: onManifest[0]?.id ?? existing?.category_id,
  });
  const subTypeId = await checkSubType(tx, ctx, categoryId, input.subTypeId, existing?.sub_type_id);
  const refs = await assertActiveReferences(
    tx,
    ctx.shop,
    { purityId: input.purityId, styleId: input.styleId },
    { purityId: existing?.purity_id, styleId: existing?.style_id },
  );
  // The kind's room on the manifest, counted under the parcel lock (S5 AC3, AC4).
  const { rows: kindRows } = await tx.client.query<{ name: string; listed: number | null; kind: string | null; tagged: number }>(
    `select c.name,
            (select sum(r.item_count) from parcel_manifest_rows r
              where r.shop_id = c.shop_id and r.parcel_id = $3 and r.category_id = c.id)::int as listed,
            (select r.kind from parcel_manifest_rows r
              where r.shop_id = c.shop_id and r.parcel_id = $3 and r.category_id = c.id order by r.position limit 1) as kind,
            (select count(*) from pieces p
              where p.shop_id = c.shop_id and p.parcel_id = $3 and p.category_id = c.id
                and ($4::uuid is null or p.id <> $4::uuid))::int as tagged
       from categories c where c.shop_id = $1 and c.id = $2`,
    [shopId, categoryId, parcel.id, existing?.id ?? null],
  );
  const kindRow = kindRows[0];
  if (kindRow.listed === null) throw new DomainError(kindNotOnListMessage(kindRow.name));
  const kind = kindRow.kind ?? kindRow.name;
  if (kindRow.tagged >= kindRow.listed) throw new DomainError(kindFullMessage(kindRow.listed, kind));
  const tagNo = await assertTagNumberFree(tx, ctx.shop, input.tagNo, existing?.id);
  const huid = await assertHuidFree(tx, ctx.shop, input.huid, existing?.tag_no);
  // A parcel weighed in trays names the tray each piece came from; a single reading has none.
  let trayWeighingId: string | null = null;
  let trayNo: number | null = null;
  if (counts.weighings > 1) {
    if (input.trayNo === undefined || input.trayNo > counts.weighings) {
      throw new ValidationError('trayNo', PARCEL_MESSAGES.trayNotOnParcel);
    }
    const { rows } = await tx.client.query<{ id: string }>(
      'select id from parcel_weighings where shop_id = $1 and parcel_id = $2 order by position offset $3 limit 1',
      [shopId, parcel.id, input.trayNo - 1],
    );
    trayWeighingId = rows[0].id;
    trayNo = input.trayNo;
  }
  const label = async (table: 'purities' | 'styles', column: 'label' | 'name', id: string | null | undefined) =>
    id ? (await tx.client.query<{ v: string }>(`select ${column} as v from ${table} where shop_id = $1 and id = $2`, [shopId, id])).rows[0].v : null;
  return {
    tagNo,
    name: input.name,
    categoryId,
    subTypeId,
    kind,
    purityId: refs.purityId ?? null,
    purity: await label('purities', 'label', refs.purityId),
    styleId: refs.styleId ?? null,
    style: await label('styles', 'name', refs.styleId),
    huid,
    scaleUuid,
    trayWeighingId,
    trayNo,
  };
}
/** The pieces columns a checked tag sets, on a new piece and on a re-tag alike. */
export function tagColumns(tag: CheckedTag, input: TagInput): Record<string, unknown> {
  return {
    name: tag.name,
    kind: tag.kind,
    category_id: tag.categoryId,
    sub_type_id: tag.subTypeId,
    purity: tag.purity,
    purity_id: tag.purityId,
    style: tag.style,
    style_id: tag.styleId,
    collection: input.collection || null,
    size: input.size || null,
    huid: tag.huid,
    stone_count: input.stoneCount ?? null,
    gross_units: input.grossG,
    stone_units: input.stoneG,
    wax_units: input.waxG ?? null,
    scale_id: tag.scaleUuid,
    tray_weighing_id: tag.trayWeighingId,
    note: input.note || null,
  };
}
/** Write `fn` with the tag number and HUID indexes turned into their sentences (two saves at once). */
export function withTagIndexes<T>(tx: Tx, ctx: OperationCtx, tag: CheckedTag, fn: () => Promise<T>): Promise<T> {
  return withTagUniqueViolations(tag.tagNo, () => (tag.huid === null ? fn() : withHuidUniqueViolations(tx, ctx.shop, tag.huid, fn)));
}
/** The audit fields of a tag: weights in integer units, scale and tray as the caller sees them. */
export function tagAuditValues(tag: { kind: string | null; name: string; purity: string | null; huid: string | null }, values: {
  grossUnits: number;
  stoneUnits: number;
  scaleCode: string | null;
  trayNo: number | null;
  photoFileIds: string[];
  /** The stones by type (type code and units); left out of the entry when not given. */
  stones?: ReadonlyArray<{ typeId: string; weightUnits: number }>;
  waxUnits?: number | null;
}): Record<string, unknown> {
  return {
    kind: tag.kind,
    name: tag.name,
    purity: tag.purity,
    huid: tag.huid,
    grossG: values.grossUnits,
    stoneG: values.stoneUnits,
    ...(values.stones === undefined ? {} : { stones: values.stones.map((s) => `${s.typeId} ${s.weightUnits}`) }),
    ...(values.waxUnits === undefined ? {} : { waxG: values.waxUnits }),
    scaleId: values.scaleCode,
    trayNo: values.trayNo,
    photoFileIds: values.photoFileIds,
  };
}
/** The piece's photos still in the store (as `readParcel` lists them): file and attachment codes, in position order. */
export async function piecePhotos(tx: Tx, ctx: OperationCtx, pieceId: string): Promise<Array<{ file: string; attachment: string }>> {
  const { rows } = await tx.client.query<{ file: string; attachment: string }>(
    `select f.code as file, a.code as attachment
       from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
      where a.shop_id = $1 and a.piece_id = $2 and a.owner_type = 'piece' and a.role = 'photo'
        and f.removed_at is null
      order by a.position`,
    [ctx.shop.shopId, pieceId],
  );
  return rows;
}
/**
 * The files of `codes` to attach as new photos: each must be an image the caller uploaded that is
 * on no record yet; otherwise "Pick a photo you uploaded that is not on another record.". The file
 * row is locked first, so two saves of one file on two parcels at once give one attachment: the
 * second reads "on no record" after the first commits (a fresh statement, so a fresh snapshot).
 */
export async function checkNewPhotos(tx: Tx, ctx: OperationCtx, codes: readonly string[]): Promise<Array<{ id: string; code: string }>> {
  if (new Set(codes).size !== codes.length) throw new ValidationError('photoFileIds', PARCEL_MESSAGES.photoNotYours);
  const files = [];
  for (const code of codes) {
    await tx.client.query('select 1 from stored_files where shop_id = $1 and code = $2 for update', [ctx.shop.shopId, code]);
    const { rows } = await tx.client.query<{ id: string; ok: boolean }>(
      `select f.id,
              (f.uploaded_by = $3 and f.removed_at is null and f.content_type like 'image/%'
               and not exists (select 1 from attachments a where a.shop_id = f.shop_id and a.file_id = f.id)) as ok
         from stored_files f where f.shop_id = $1 and f.code = $2`,
      [ctx.shop.shopId, code, ctx.by.id],
    );
    if (!rows[0]?.ok) throw new ValidationError('photoFileIds', PARCEL_MESSAGES.photoNotYours);
    files.push({ id: rows[0].id, code });
  }
  return files;
}
/** Attach the files as the piece's photos, after any it has, in the order given. */
export async function attachPhotos(tx: Tx, ctx: OperationCtx, tagNo: string, files: ReadonlyArray<{ id: string; code: string }>): Promise<void> {
  for (const file of files) await attach(tx, ctx.shop, ctx.by, ctx.at, { file, ownerType: 'piece', ownerId: tagNo, role: 'photo' });
}
export async function detachPhoto(tx: Tx, ctx: OperationCtx, attachmentCode: string): Promise<void> {
  await detach(tx, ctx.shop, ctx.by, ctx.at, attachmentCode);
}
/** The scale's code, for the audit entry and the read. */
export async function scaleCodeOf(tx: Tx, ctx: OperationCtx, scaleUuid: string | null): Promise<string | null> {
  if (scaleUuid === null) return null;
  const { rows } = await tx.client.query<{ code: string }>('select code from scales where shop_id = $1 and id = $2', [ctx.shop.shopId, scaleUuid]);
  return rows[0]?.code ?? null;
}
/** The 1-based tray of a weighing on the parcel, or null. */
export async function trayNoOf(tx: Tx, ctx: OperationCtx, parcelId: string, weighingId: string | null): Promise<number | null> {
  if (weighingId === null) return null;
  const { rows } = await tx.client.query<{ n: number }>(
    `select n from (select id, row_number() over (order by position)::int as n
                      from parcel_weighings where shop_id = $1 and parcel_id = $2) w
      where w.id = $3`,
    [ctx.shop.shopId, parcelId, weighingId],
  );
  return rows[0]?.n ?? null;
}

/** The piece's stones as the audit entry records them (type code and units), in slip order. */
export async function stonesForAudit(tx: Tx, pieceId: string): Promise<Array<{ typeId: string; weightUnits: number }>> {
  return (await readPieceInclusions(tx.client, pieceId)).map((s) => ({ typeId: s.inclusionTypeId, weightUnits: s.weightUnits }));
}
