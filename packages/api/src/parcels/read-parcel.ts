/**
 * Read Parcel (EP-21): one parcel with its weighings (trays numbered from 1 in position order),
 * totals, manifest rows with what is tagged and left, pieces in tagging order with their checks
 * (who, when, the re-weigh and the answers, including "no hallmark"),
 * re-tag requests and photos (attachments, owner piece, role photo, in position order), and the
 * progress. Net is computed on read with `netUnits`, never stored. A manifest row is matched to
 * pieces by category; when two rows name one category the pieces fill them in row order.
 */
import { type contract, mgText, netUnits, type OperationResult, type ParcelStage, type ParcelStatus, unitsToGrams } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { readStonesOfPieces } from '../reference/piece-inclusions.js';
type Detail = OperationResult<'readParcel'>['parcel'];
interface ParcelRow {
  id: string;
  code: string;
  karigar_code: string;
  karigar_name: string;
  job_code: string | null;
  po_ref: string | null;
  arrived_at: Date | null;
  stage: ParcelStage;
  status: ParcelStatus;
  resolution: Detail['resolution'];
  recheck_tag_no: string | null;
  tag_weight_units: number | null;
  tag_weight_scale_code: string | null;
  tag_weighed_by_name: string | null;
  tag_weighed_at: Date | null;
  version: number;
}
interface WeighingRow {
  id: string;
  label: string;
  scale_code: string | null;
  gross_units: number;
  stone_units: number;
}
interface ManifestRow {
  category_id: string | null;
  category_code: string | null;
  kind: string;
  item_count: number;
}
interface PieceRow {
  id: string;
  tag_no: string;
  name: string;
  category_id: string | null;
  category_code: string | null;
  kind: string | null;
  sub_type_code: string | null;
  sub_type: string | null;
  purity_code: string | null;
  style_code: string | null;
  collection: string | null;
  size: string | null;
  huid: string | null;
  stone_count: number | null;
  gross_units: number;
  stone_units: number;
  scale_code: string | null;
  tray_weighing_id: string | null;
  tagged_by_name: string | null;
  tagged_at: Date | null;
  checked: boolean;
  qc_by_name: string | null;
  qc_at: Date | null;
  qc_reweigh_units: string | null;
  qc_scale_agrees: boolean | null;
  qc_hallmark: boolean | null;
  qc_no_hallmark: boolean | null;
  qc_deductions: boolean | null;
  retag_requested_by_name: string | null;
  retag_requested_at: Date | null;
  retag_reason: string | null;
  photo_file_ids: string[];
  version: number;
  wax_units: string | null;
  note: string | null;
}
const grams = (gross: number, stone: number) => ({
  grossG: unitsToGrams(gross),
  stoneG: unitsToGrams(stone),
  netG: unitsToGrams(netUnits(gross, stone)),
});
export const readParcel: Handler<typeof contract.readParcel> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const parcel = (
    await tx.client.query<ParcelRow>(
      `select p.id, p.code, k.code as karigar_code, k.name as karigar_name, j.code as job_code, p.po_ref, p.arrived_at,
              p.stage, p.status, p.resolution, rp.tag_no as recheck_tag_no, p.version,
              p.tag_weight_units, ts.code as tag_weight_scale_code, p.tag_weighed_by_name, p.tag_weighed_at
         from parcels p
         join karigars k on k.shop_id = p.shop_id and k.id = p.karigar_id
         left join karigar_jobs j on j.shop_id = p.shop_id and j.id = p.job_id
         left join pieces rp on rp.shop_id = p.shop_id and rp.id = p.recheck_piece_id
         left join scales ts on ts.shop_id = p.shop_id and ts.id = p.tag_weight_scale_id
        where p.shop_id = $1 and p.code = $2`,
      [shopId, input.parcelId],
    )
  ).rows[0];
  if (!parcel) throw new NotFoundError('Parcel', input.parcelId);
  const weighings = (
    await tx.client.query<WeighingRow>(
      `select w.id, w.label, s.code as scale_code, w.gross_units, w.stone_units
         from parcel_weighings w
         left join scales s on s.shop_id = w.shop_id and s.id = w.scale_id
        where w.shop_id = $1 and w.parcel_id = $2
        order by w.position`,
      [shopId, parcel.id],
    )
  ).rows;
  const manifestRows = (
    await tx.client.query<ManifestRow>(
      `select r.category_id, c.code as category_code, r.kind, r.item_count
         from parcel_manifest_rows r
         left join categories c on c.shop_id = r.shop_id and c.id = r.category_id
        where r.shop_id = $1 and r.parcel_id = $2
        order by r.position`,
      [shopId, parcel.id],
    )
  ).rows;
  const pieces = (
    await tx.client.query<PieceRow>(
      `select p.id, p.tag_no, p.name, p.category_id, c.code as category_code, coalesce(c.name, p.kind) as kind,
              sub.code as sub_type_code, sub.name as sub_type,
              pu.code as purity_code, st.code as style_code, p.collection, p.size, p.huid, p.stone_count,
              p.gross_units, p.stone_units, p.wax_units, s.code as scale_code, p.tray_weighing_id, p.tagged_by_name, p.tagged_at, p.note,
              t.id is not null as checked, t.checked_by_name as qc_by_name, t.checked_at as qc_at, t.reweigh_units as qc_reweigh_units,
              t.scale_agrees as qc_scale_agrees, t.hallmark as qc_hallmark, t.no_hallmark as qc_no_hallmark, t.deductions as qc_deductions,
              p.retag_requested_by_name, p.retag_requested_at, p.retag_reason,
              array(select f.code from attachments a
                      join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
                     where a.shop_id = p.shop_id and a.piece_id = p.id and a.owner_type = 'piece' and a.role = 'photo'
                       and f.removed_at is null
                     order by a.position) as photo_file_ids,
              p.version
         from pieces p
         left join categories c on c.shop_id = p.shop_id and c.id = p.category_id
         left join category_sub_types sub on sub.shop_id = p.shop_id and sub.id = p.sub_type_id
         left join purities pu on pu.shop_id = p.shop_id and pu.id = p.purity_id
         left join styles st on st.shop_id = p.shop_id and st.id = p.style_id
         left join scales s on s.shop_id = p.shop_id and s.id = p.scale_id
         left join parcel_qc_ticks t on t.shop_id = p.shop_id and t.parcel_id = p.parcel_id and t.piece_id = p.id
        where p.shop_id = $1 and p.parcel_id = $2
        order by p.tagged_at nulls last, p.tag_no`,
      [shopId, parcel.id],
    )
  ).rows;
  const trayNoOf = new Map(weighings.map((w, i) => [w.id, i + 1]));
  const stonesOf = await readStonesOfPieces(tx.client, pieces.map((p) => p.id));
  // Pieces per kind: by category when the row has one, else by the kind's words.
  const keyOf = (categoryId: string | null, kind: string | null) => (categoryId !== null ? `c:${categoryId}` : `k:${kind ?? ''}`);
  const remaining = new Map<string, number>();
  for (const p of pieces) {
    const key = keyOf(p.category_id, p.kind);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  const manifest = manifestRows.map((r) => {
    const key = keyOf(r.category_id, r.kind);
    const tagged = Math.min(r.item_count, remaining.get(key) ?? 0);
    remaining.set(key, (remaining.get(key) ?? 0) - tagged);
    return { kindId: r.category_code, kind: r.kind, count: r.item_count, tagged, left: r.item_count - tagged };
  });
  const sum = (rows: ReadonlyArray<{ gross_units: number; stone_units: number }>) =>
    rows.reduce((t, r) => ({ gross: t.gross + r.gross_units, stone: t.stone + r.stone_units }), { gross: 0, stone: 0 });
  const totals = sum(weighings);
  const tagged = sum(pieces);
  const detail: Detail = {
    id: parcel.code,
    karigar: { id: parcel.karigar_code, name: parcel.karigar_name },
    jobId: parcel.job_code,
    poRef: parcel.po_ref,
    arrivedAt: parcel.arrived_at?.toISOString() ?? null,
    stage: parcel.stage,
    status: parcel.status,
    resolution: parcel.resolution,
    recheckTagNo: parcel.recheck_tag_no,
    weighings: weighings.map((w, i) => ({
      trayNo: i + 1,
      label: w.label,
      scaleId: w.scale_code,
      ...grams(w.gross_units, w.stone_units),
    })),
    totals: grams(totals.gross, totals.stone),
    manifest,
    pieces: pieces.map((p, i) => ({
      tagNo: p.tag_no,
      itemNo: i + 1,
      name: p.name,
      kindId: p.category_code,
      kind: p.kind,
      subTypeId: p.sub_type_code,
      subType: p.sub_type,
      purityId: p.purity_code,
      styleId: p.style_code,
      collection: p.collection,
      size: p.size,
      huid: p.huid,
      stoneCount: p.stone_count,
      ...grams(p.gross_units, p.stone_units),
      stones: stonesOf.get(p.id) ?? [],
      waxG: p.wax_units === null ? null : unitsToGrams(Number(p.wax_units)),
      note: p.note,
      scaleId: p.scale_code,
      trayNo: p.tray_weighing_id === null ? null : (trayNoOf.get(p.tray_weighing_id) ?? null),
      taggedByName: p.tagged_by_name,
      taggedAt: p.tagged_at?.toISOString() ?? null,
      checked: p.checked,
      check: p.checked
        ? {
            byName: p.qc_by_name,
            at: p.qc_at?.toISOString() ?? null,
            reweighG: p.qc_reweigh_units === null ? null : unitsToGrams(Number(p.qc_reweigh_units)),
            scaleAgrees: p.qc_scale_agrees === true,
            hallmark: p.qc_hallmark === true,
            noHallmark: p.qc_no_hallmark === true,
            deductions: p.qc_deductions === true,
          }
        : null,
      retag:
        p.retag_requested_by_name !== null && p.retag_requested_at !== null
          ? { byName: p.retag_requested_by_name, at: p.retag_requested_at.toISOString(), reason: p.retag_reason }
          : null,
      photoFileIds: p.photo_file_ids,
      version: p.version,
    })),
    progress: {
      tagged: pieces.length,
      expected: manifestRows.reduce((t, r) => t + r.item_count, 0),
      checked: pieces.filter((p) => p.checked).length,
    },
    netSoFarG: unitsToGrams(netUnits(tagged.gross, tagged.stone)),
    tagWeight:
      parcel.tag_weight_units === null
        ? null
        : {
            weightG: unitsToGrams(parcel.tag_weight_units),
            text: mgText(parcel.tag_weight_units),
            scaleId: parcel.tag_weight_scale_code,
            byName: parcel.tag_weighed_by_name,
            at: parcel.tag_weighed_at?.toISOString() ?? null,
          },
    version: parcel.version,
  };
  return { ok: true, parcel: detail };
};
