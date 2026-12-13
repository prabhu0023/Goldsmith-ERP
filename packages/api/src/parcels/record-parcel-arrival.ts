/**
 * Record Parcel arrival (EP-21-S2, S3, S4): the parcel's weighings and manifest in one
 * transaction with its stage and the audit entry.
 *
 *   * With `parcelId`: a handed-over parcel. It is locked, must be open and not yet weighed
 *     ("This parcel has already been weighed." comes before the version check, so the loser of
 *     two arrivals at once gets that sentence, not conflict, S2 AC5), then its version is checked.
 *   * Without it: a parcel with no job (S4). The karigar must be active (closes FU-030 server
 *     side) and the code is the next BATCH-YYYY-NNN from the hand-over's counter.
 *
 * Labels ("Whole parcel", "Tray N") and positions are the server's. Each scale must be registered
 * and active; a weight above its capacity is warned on the client and never refused (EP-14-S11).
 * The first scale becomes the caller's remembered scale for this session (EP-14-S9). A create, so
 * the router's Idempotency-Key answers a repeat with the same code.
 */
import {
  type ArrivalWeighingInput,
  checkArrivalInput,
  type contract,
  DomainError,
  KARIGAR_MESSAGES,
  PARCEL_MESSAGES,
  tagWeightToUnits,
  trayLabel,
} from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { assertKarigarActive } from '../karigars/active-check.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
import { resolveReference } from '../reference/reference-store.js';
import { checkWeighingScale } from '../scales/check-weighing-scale.js';
import { rememberScale } from '../scales/last-scale.js';
import { assertParcelOpen, assertParcelVersion, type LockedParcel, lockParcel, recomputeStage } from './parcel-store.js';
export interface CheckedWeighing {
  scaleCode: string;
  scaleUuid: string;
  grossUnits: number;
  stoneUnits: number;
}
/** Each weighing's scale must be registered and active (checkWeighingScale, in order). */
export async function checkWeighingScales(
  tx: Tx,
  ctx: OperationCtx,
  weighings: readonly ArrivalWeighingInput[],
): Promise<CheckedWeighing[]> {
  const checked: CheckedWeighing[] = [];
  for (const w of weighings) {
    const { scaleUuid } = await checkWeighingScale(tx, ctx, w.scaleId, w.grossUnits);
    checked.push({ scaleCode: w.scaleId, scaleUuid, grossUnits: w.grossUnits, stoneUnits: w.stoneUnits });
  }
  return checked;
}
/** Insert the weighings from `firstPosition` on; returns their audit rows (label, scale, units). */
export async function insertWeighings(
  tx: Tx,
  ctx: OperationCtx,
  parcelId: string,
  weighings: readonly CheckedWeighing[],
  { firstPosition, total }: { firstPosition: number; total: number },
): Promise<Array<{ label: string; scaleId: string; grossG: number; stoneG: number }>> {
  const rows = [];
  for (const [i, w] of weighings.entries()) {
    const position = firstPosition + i;
    const label = trayLabel(position + 1, total);
    await insertScoped(tx.client, ctx.shop, 'parcel_weighings', {
      parcel_id: parcelId,
      position,
      label,
      scale_id: w.scaleUuid,
      gross_units: w.grossUnits,
      stone_units: w.stoneUnits,
    });
    rows.push({ label, scaleId: w.scaleCode, grossG: w.grossUnits, stoneG: w.stoneUnits });
  }
  return rows;
}
const weighingInputs = (weighings: ReadonlyArray<{ scaleId: string; grossG: number; stoneG: number }>): ArrivalWeighingInput[] =>
  weighings.map((w) => ({ scaleId: w.scaleId, grossUnits: w.grossG, stoneUnits: w.stoneG }));
export const recordParcelArrival: Handler<typeof contract.recordParcelArrival> = async (tx, ctx, input) => {
  const weighings = weighingInputs(input.weighings);
  const poRef = input.poRef === undefined || input.poRef === '' ? null : input.poRef;
  let parcel: LockedParcel | null = null;
  let karigarId: string;
  let karigarCode: string | null = null;
  if (input.parcelId !== undefined) {
    parcel = await lockParcel(tx, ctx, input.parcelId);
    assertParcelOpen(parcel);
    const { rows } = await tx.client.query<{ n: number }>(
      'select count(*)::int as n from parcel_weighings where shop_id = $1 and parcel_id = $2',
      [ctx.shop.shopId, parcel.id],
    );
    if (rows[0].n > 0) throw new DomainError(PARCEL_MESSAGES.alreadyWeighed);
    if (input.version === undefined) throw new ValidationError('version', 'version is required.');
    assertParcelVersion(parcel, input.version);
    karigarId = parcel.karigar_id;
  } else {
    if (input.karigarId === undefined) throw new ValidationError('karigarId', KARIGAR_MESSAGES.noKarigar);
    const karigar = await assertKarigarActive(tx, ctx.shop, input.karigarId);
    karigarId = karigar.id;
    karigarCode = karigar.code;
  }
  const refusal = checkArrivalInput({ weighings, manifest: input.manifest });
  if (refusal !== null) throw new DomainError(refusal);
  const checked = await checkWeighingScales(tx, ctx, weighings);
  // A tag weight typed with the arrival (EP-21-S15): blank counts as none; a bad figure refuses the whole arrival.
  let tagUnits: number | null = null;
  if (input.tagWeight !== undefined && input.tagWeight.value.trim() !== '') {
    const parsed = tagWeightToUnits(input.tagWeight.value, input.tagWeight.unit);
    if (!parsed.ok) throw new DomainError(parsed.error);
    tagUnits = parsed.units;
  }
  const manifest: Array<{ categoryId: string; kind: string; count: number }> = [];
  for (const [i, row] of input.manifest.entries()) {
    const categoryId = await resolveReference(tx, ctx.shop, 'categories', row.kindId, { field: `manifest.${i}.kindId` });
    const { rows } = await tx.client.query<{ name: string }>('select name from categories where shop_id = $1 and id = $2', [
      ctx.shop.shopId,
      categoryId,
    ]);
    manifest.push({ categoryId, kind: rows[0].name, count: row.count });
  }
  if (parcel === null) {
    const code = await nextCode(tx.client, ctx.shop, { table: 'parcels', prefix: `BATCH-${ctx.at.getUTCFullYear()}` });
    parcel = await insertScoped<LockedParcel>(tx.client, ctx.shop, 'parcels', {
      code,
      karigar_id: karigarId,
      job_id: null,
      po_ref: poRef,
      arrived_at: ctx.at,
    });
  } else if (poRef !== null && poRef !== parcel.po_ref) {
    await tx.client.query('update parcels set po_ref = $3 where shop_id = $1 and id = $2', [ctx.shop.shopId, parcel.id, poRef]);
  }
  const weighingRows = await insertWeighings(tx, ctx, parcel.id, checked, { firstPosition: 0, total: checked.length });
  for (const [position, row] of manifest.entries()) {
    await insertScoped(tx.client, ctx.shop, 'parcel_manifest_rows', {
      parcel_id: parcel.id,
      position,
      kind: row.kind,
      category_id: row.categoryId,
      item_count: row.count,
    });
  }
  if (tagUnits !== null) {
    await tx.client.query(
      `update parcels set tag_weight_units = $3, tag_weight_scale_id = $4, tag_weighed_by = $5, tag_weighed_by_name = $6, tag_weighed_at = $7
        where shop_id = $1 and id = $2`,
      [ctx.shop.shopId, parcel.id, tagUnits, checked[0].scaleUuid, ctx.by.id, ctx.by.name, ctx.at],
    );
  }
  const { stage } = await recomputeStage(tx, ctx, parcel);
  if (ctx.sessionId !== undefined) await rememberScale(tx, ctx, checked[0].scaleUuid, ctx.sessionId);
  const items = manifest.reduce((sum, r) => sum + r.count, 0);
  const noJob = input.parcelId === undefined;
  await auditChange(tx, ctx, {
    kind: noJob ? 'parcel_created_without_job' : 'parcel_arrival_recorded',
    entityId: parcel.code,
    summary: noJob
      ? `Parcel ${parcel.code} received with no job: ${checked.length} weighing(s), ${items} items`
      : `Parcel ${parcel.code} weighed in: ${checked.length} weighing(s), ${items} items`,
    before: null,
    after: {
      ...(noJob ? { karigarId: karigarCode, poRef } : {}),
      stage,
      ...(tagUnits !== null ? { tagWeightG: tagUnits, enteredValue: input.tagWeight?.value.trim(), enteredUnit: input.tagWeight?.unit } : {}),
      weighings: weighingRows,
      manifest: manifest.map((r, i) => ({ kindId: input.manifest[i].kindId, kind: r.kind, count: r.count })),
    },
  });
  return { ok: true, id: parcel.code };
};
