/**
 * Read Karigar recent gaps (EP-23-S13, G4): the "Is this like him?" panel of `parcel-clear`. The
 * parcel's karigar (code, name, specialties as one line), the gold issued on its job, his last six
 * released parcels other than this one, newest first (the same source as the EP-16 scorecard:
 * released parcels' signed `gap_net_units` and `released_at`, no time window), and today's gap
 * against his usual from `usualLine` (integers, ratio rounded down; "No earlier parcels to compare
 * with." when he has none). `usual` is null only while the parcel has no gap (incomplete). Owner only.
 */
import { type contract, mgText, unitsToGrams, usualLine } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
/** G4 default: the last six released parcels (FU-EP23-05). */
const LAST_GAPS = 6;
/** "Kundan and Polki"; three or more: "Kundan, Polki and Temple". */
const specialtyLine = (names: readonly string[]): string | null =>
  names.length === 0 ? null : names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
export const readKarigarRecentGaps: Handler<typeof contract.readKarigarRecentGaps> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const parcel = (
    await tx.client.query<{
      id: string;
      karigar_id: string;
      karigar_code: string;
      karigar_name: string;
      specialties: string[];
      gold_issued_units: number | null;
      gap_net_units: number | null;
    }>(
      `select p.id, p.karigar_id, k.code as karigar_code, k.name as karigar_name,
              coalesce((select array_agg(s.specialty order by s.position) from karigar_specialties s
                         where s.shop_id = k.shop_id and s.karigar_id = k.id), '{}') as specialties,
              j.gold_issued_units, p.gap_net_units
         from parcels p
         join karigars k on k.shop_id = p.shop_id and k.id = p.karigar_id
         left join karigar_jobs j on j.shop_id = p.shop_id and j.id = p.job_id
        where p.shop_id = $1 and p.code = $2`,
      [shopId, input.parcelId],
    )
  ).rows[0];
  if (!parcel) throw new NotFoundError('Parcel', input.parcelId);
  const { rows } = await tx.client.query<{ code: string; gap_net_units: number; released_at: Date }>(
    `select code, gap_net_units, released_at from parcels
      where shop_id = $1 and karigar_id = $2 and id <> $3 and status = 'released' and gap_net_units is not null and released_at is not null
      order by released_at desc, id desc
      limit $4`,
    [shopId, parcel.karigar_id, parcel.id, LAST_GAPS],
  );
  const gaps = rows.map((r) => ({
    parcelId: r.code,
    gapUnits: Number(r.gap_net_units),
    gapG: unitsToGrams(Number(r.gap_net_units)),
    gapMg: mgText(Math.abs(Number(r.gap_net_units))),
    releasedAt: r.released_at.toISOString(),
  }));
  const today = parcel.gap_net_units === null ? null : Number(parcel.gap_net_units);
  return {
    ok: true,
    karigar: { id: parcel.karigar_code, name: parcel.karigar_name, specialty: specialtyLine(parcel.specialties) },
    goldIssuedG: parcel.gold_issued_units === null ? null : unitsToGrams(Number(parcel.gold_issued_units)),
    todayUnits: today,
    todayMg: today === null ? null : mgText(Math.abs(today)),
    gaps,
    usual: today === null ? null : usualLine(today, gaps.map((g) => g.gapUnits)),
  };
};
