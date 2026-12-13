/**
 * Record Parcel Tag Weight (EP-21-S15): the weight of the paper tags cut off the parcel and weighed
 * on their own, in the unit the weigher chose (milligrams by default), stored as units of 0.0001 g.
 * Allowed any time the parcel is open, also after tagging started, and it replaces an earlier
 * figure. It is added to the pieces in the exact-match gate, so the verdict is worked out again
 * here: a tag weight that makes the parcel disagree stops it and notifies the owner through the
 * existing path (`syncParcelVerdict`). Nothing here refuses tagging; a stopped or released parcel
 * refuses with the existing sentences, so the owner's three ways out stay the only way out of a stop.
 */
import { type contract, DomainError, PARCEL_MESSAGES, tagWeightToUnits } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import type { Handler } from '../pipeline/registry.js';
import { checkWeighingScale } from '../scales/index.js';
import { assertParcelOpen, assertParcelVersion, lockParcel, parcelCounts, recomputeStage } from './parcel-store.js';
import { syncParcelVerdict } from './parcel-verdict.js';

export const recordParcelTagWeight: Handler<typeof contract.recordParcelTagWeight> = async (tx, ctx, input) => {
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  assertParcelOpen(parcel);
  const counts = await parcelCounts(tx, ctx, parcel.id);
  if (counts.weighings === 0) throw new DomainError(PARCEL_MESSAGES.weighFirst);
  assertParcelVersion(parcel, input.version);
  const parsed = tagWeightToUnits(input.tagWeight.value, input.tagWeight.unit);
  if (!parsed.ok) throw new DomainError(parsed.error);
  const scale = input.scaleId ? await checkWeighingScale(tx, ctx, input.scaleId, parsed.units) : null;
  const before = (
    await tx.client.query<{ tag_weight_units: number | null }>('select tag_weight_units from parcels where shop_id = $1 and id = $2', [
      ctx.shop.shopId,
      parcel.id,
    ])
  ).rows[0];
  await tx.client.query(
    `update parcels set tag_weight_units = $3, tag_weight_scale_id = $4, tag_weighed_by = $5, tag_weighed_by_name = $6, tag_weighed_at = $7
      where shop_id = $1 and id = $2`,
    [ctx.shop.shopId, parcel.id, parsed.units, scale?.scaleUuid ?? null, ctx.by.id, ctx.by.name, ctx.at],
  );
  const { stage } = await recomputeStage(tx, ctx, parcel);
  await syncParcelVerdict(tx, ctx, parcel);
  await auditChange(tx, ctx, {
    kind: 'parcel_tag_weight_recorded',
    entityId: parcel.code,
    summary: `Tag weight of parcel ${parcel.code} recorded: ${input.tagWeight.value.trim()} ${input.tagWeight.unit}`,
    // Keys ending in G hold integer units of 0.0001 g (isWeightKey).
    before: { tagWeightG: before.tag_weight_units },
    after: {
      tagWeightG: parsed.units,
      enteredValue: input.tagWeight.value.trim(),
      enteredUnit: input.tagWeight.unit,
      scaleId: input.scaleId || null,
      stage,
    },
  });
  return { ok: true };
};
