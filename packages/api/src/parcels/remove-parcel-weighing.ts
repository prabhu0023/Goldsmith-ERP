/**
 * Remove Parcel weighing (EP-21-S3 "add or remove trays before tagging"): take one mistyped tray
 * off a weighed parcel, only while it is open and has no piece. The parcel is locked; once tagging
 * has started the server refuses with "Tagging has started. Weighings can no longer change."
 * before the version check. The last weighing stays ("A parcel keeps at least one weighing.").
 * The rest are relabelled in position order: "Tray N", or "Whole parcel" when one is left.
 */
import { type contract, DomainError, PARCEL_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import type { Handler } from '../pipeline/registry.js';
import { assertParcelOpen, assertParcelVersion, lockParcel, parcelCounts, recomputeStage } from './parcel-store.js';
export const removeParcelWeighing: Handler<typeof contract.removeParcelWeighing> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  assertParcelOpen(parcel);
  const counts = await parcelCounts(tx, ctx, parcel.id);
  if (counts.weighings === 0) throw new DomainError(PARCEL_MESSAGES.weighFirst);
  if (counts.tagged > 0) throw new DomainError(PARCEL_MESSAGES.taggingStarted);
  assertParcelVersion(parcel, input.version);
  if (input.trayNo > counts.weighings) throw new DomainError(PARCEL_MESSAGES.trayNotOnParcel);
  if (counts.weighings === 1) throw new DomainError(PARCEL_MESSAGES.keepOneWeighing);
  const { rows } = await tx.client.query<{ id: string; label: string; scale_code: string | null; gross_units: string; stone_units: string }>(
    `select w.id, w.label, s.code as scale_code, w.gross_units, w.stone_units
       from (select id, label, scale_id, gross_units, stone_units, row_number() over (order by position) as n
               from parcel_weighings where shop_id = $1 and parcel_id = $2) w
       left join scales s on s.shop_id = $1 and s.id = w.scale_id
      where w.n = $3`,
    [shopId, parcel.id, input.trayNo],
  );
  const removed = rows[0];
  await tx.client.query('delete from parcel_weighings where shop_id = $1 and id = $2', [shopId, removed.id]);
  const total = counts.weighings - 1;
  await tx.client.query(
    `update parcel_weighings w set label = o.label
       from (select id, case when $3 = 1 then 'Whole parcel' else 'Tray ' || row_number() over (order by position) end as label
               from parcel_weighings where shop_id = $1 and parcel_id = $2) o
      where w.id = o.id and w.label <> o.label`,
    [shopId, parcel.id, total],
  );
  await recomputeStage(tx, ctx, parcel);
  await auditChange(tx, ctx, {
    kind: 'parcel_weighing_removed',
    entityId: parcel.code,
    summary: `${removed.label} removed from parcel ${parcel.code}`,
    before: {
      weighingCount: counts.weighings,
      weighing: { trayNo: input.trayNo, label: removed.label, scaleId: removed.scale_code, grossG: Number(removed.gross_units), stoneG: Number(removed.stone_units) },
    },
    after: { weighingCount: total },
  });
  return { ok: true };
};
