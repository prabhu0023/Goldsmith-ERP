/**
 * Add Parcel weighings (EP-21-S3 AC4): more trays on a weighed parcel, only while it is open and
 * has no piece. The parcel is locked; once tagging has started the server refuses with "Tagging
 * has started. Weighings can no longer change." before the version check. New trays continue the
 * positions, and every weighing is labelled "Tray N" in position order (a single "Whole parcel"
 * reading becomes "Tray 1").
 */
import { checkWeighingsInput, type contract, DomainError, PARCEL_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import type { Handler } from '../pipeline/registry.js';
import { assertParcelOpen, assertParcelVersion, lockParcel, parcelCounts, recomputeStage } from './parcel-store.js';
import { checkWeighingScales, insertWeighings } from './record-parcel-arrival.js';
export const addParcelWeighings: Handler<typeof contract.addParcelWeighings> = async (tx, ctx, input) => {
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  assertParcelOpen(parcel);
  const counts = await parcelCounts(tx, ctx, parcel.id);
  // A parcel not weighed yet is weighed through Record Parcel arrival, with its manifest.
  if (counts.weighings === 0) throw new DomainError(PARCEL_MESSAGES.weighFirst);
  if (counts.tagged > 0) throw new DomainError(PARCEL_MESSAGES.taggingStarted);
  assertParcelVersion(parcel, input.version);
  const weighings = input.weighings.map((w) => ({ scaleId: w.scaleId, grossUnits: w.grossG, stoneUnits: w.stoneG }));
  const refusal = checkWeighingsInput(weighings, { firstTrayNo: counts.weighings + 1, trays: true });
  if (refusal !== null) throw new DomainError(refusal);
  const checked = await checkWeighingScales(tx, ctx, weighings);
  const { rows } = await tx.client.query<{ next: number }>(
    'select coalesce(max(position) + 1, 0)::int as next from parcel_weighings where shop_id = $1 and parcel_id = $2',
    [ctx.shop.shopId, parcel.id],
  );
  const total = counts.weighings + checked.length;
  const added = await insertWeighings(tx, ctx, parcel.id, checked, { firstPosition: rows[0].next, total });
  // Relabel every reading by its order, so the first "Whole parcel" becomes "Tray 1".
  await tx.client.query(
    `update parcel_weighings w set label = 'Tray ' || o.n
       from (select id, row_number() over (order by position) as n
               from parcel_weighings where shop_id = $1 and parcel_id = $2) o
      where w.id = o.id and w.label <> 'Tray ' || o.n`,
    [ctx.shop.shopId, parcel.id],
  );
  await recomputeStage(tx, ctx, parcel);
  await auditChange(tx, ctx, {
    kind: 'parcel_weighing_added',
    entityId: parcel.code,
    summary: `${added.length} tray(s) added to parcel ${parcel.code}`,
    before: { weighingCount: counts.weighings },
    after: { weighingCount: total, weighings: added },
  });
  return { ok: true };
};
