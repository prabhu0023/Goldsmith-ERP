import { gramsToUnits, kindDifferenceLine, netUnits, type OperationResult, unitsToGrams } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import type { QueryRef } from '../../query/query-keys';
/** One row of the parcels-in list (EP-21-S10). */
export type ParcelRow = OperationResult<'listParcels'>['items'][number];
/** One parcel as the arrival, tag and check screens read it. */
export type ParcelDetail = OperationResult<'readParcel'>['parcel'];
export type ParcelPiece = ParcelDetail['pieces'][number];
/**
 * One parcel. No `versionsOf`: a stop set by the owner (or by SQL in the two-browser run) may
 * arrive with the version the screen already holds, and must still refetch (S13 AC2).
 */
export const parcelQuery = (parcelId: string) => defineQuery({ op: 'readParcel', input: { parcelId }, enabled: parcelId !== '' });
/** The reads every parcel write changes. The verdict counts the tags and the checked pieces, so a tag or a check changes it too. */
const PARCEL_READS: readonly QueryRef[] = [{ op: 'readParcel' }, { op: 'readParcelVerdict' }, { op: 'listParcels' }, { op: 'readRailBadges' }];
export const recordParcelArrival = defineAction({ op: 'recordParcelArrival', affects: () => PARCEL_READS });
export const addParcelWeighings = defineAction({ op: 'addParcelWeighings', affects: () => PARCEL_READS });
export const removeParcelWeighing = defineAction({ op: 'removeParcelWeighing', affects: () => PARCEL_READS });
export const recordParcelTagWeight = defineAction({ op: 'recordParcelTagWeight', affects: () => PARCEL_READS });
export const saveTag = defineAction({ op: 'saveTag', affects: () => PARCEL_READS });
export const updateTag = defineAction({ op: 'updateTag', affects: () => PARCEL_READS });
export const qcTick = defineAction({ op: 'qcTick', affects: () => PARCEL_READS });
export const sendTagBack = defineAction({ op: 'sendTagBack', affects: () => PARCEL_READS });
/** The next tag number (EP-15-S6). A number handed out is never handed out again; nothing to refetch. */
export const reserveTag = defineAction({ op: 'reserveTagNumber' });
/** The item number a new tag gets: one above the pieces tagged so far. */
export const nextItemNo = (parcel: Pick<ParcelDetail, 'pieces'>): number => parcel.pieces.length + 1;
/** One kind of the manifest with how many are still to tag; rows naming the same kind are summed. */
export interface KindLeft {
  kindId: string;
  kind: string;
  count: number;
  left: number;
}
/**
 * The manifest kinds and what is left of each, in manifest order. A re-tag (`editing`) counts its
 * own piece as not yet tagged, so its kind keeps room for it. Rows without a category code (old
 * prototype rows) cannot be picked and are left out.
 */
export function kindsLeft(parcel: Pick<ParcelDetail, 'manifest'>, editing?: Pick<ParcelPiece, 'kindId'>): KindLeft[] {
  const byId = new Map<string, KindLeft>();
  for (const m of parcel.manifest) {
    if (m.kindId === null) continue;
    const held = byId.get(m.kindId);
    if (held) {
      held.count += m.count;
      held.left += m.left;
    } else {
      byId.set(m.kindId, { kindId: m.kindId, kind: m.kind, count: m.count, left: m.left });
    }
  }
  if (editing?.kindId) {
    const own = byId.get(editing.kindId);
    if (own) own.left += 1;
  }
  return [...byId.values()];
}
/** "Temple Haram · 1 left" for each manifest row with something still to tag (STILL TO TAG). */
export const stillToTag = (parcel: Pick<ParcelDetail, 'manifest'>): string[] =>
  parcel.manifest.filter((m) => m.left > 0).map((m) => `${m.kind} · ${m.left} left`);
/** The typed tag number is the reserved one and a saved piece now holds it (S11 AC3): reserve again. */
export const reservedTagTaken = (parcel: Pick<ParcelDetail, 'pieces'>, reserved: string | null): boolean =>
  reserved !== null && parcel.pieces.some((p) => p.tagNo === reserved);
/** Gross and stones as typed, summed in integer units, or null while any figure is missing or not a weight. */
export function pureGold(rows: readonly { gross: string; stone: string }[]): { netG: string; formula: string } | null {
  let gross = 0;
  let stone = 0;
  for (const r of rows) {
    const g = gramsToUnits(r.gross);
    const s = gramsToUnits(r.stone);
    if (!g.ok || !s.ok || g.units < 0 || s.units < 0) return null;
    gross += g.units;
    stone += s.units;
  }
  if (rows.length === 0 || stone > gross) return null;
  return { netG: unitsToGrams(netUnits(gross, stone)), formula: `${unitsToGrams(gross)} − ${unitsToGrams(stone)}` };
}
/** Units of a typed weight, or null. */
export const typedUnits = (text: string): number | null => {
  const parsed = gramsToUnits(text);
  return parsed.ok && parsed.units >= 0 ? parsed.units : null;
};
/** A gross as the form sends it: an empty field goes as 0, so the server answers with the story's sentence. */
export const grossToSend = (text: string): string => text.trim() || '0';
/** "Listed: Semi Nakas 2 · Tagged: Semi Nakas 1, Nakas 1" when the kinds tagged differ from the list, else null. */
export const kindDifference = (parcel: Pick<ParcelDetail, 'manifest' | 'pieces'>): string | null =>
  kindDifferenceLine(
    parcel.manifest.map((m) => ({ kindId: m.kindId, kind: m.kind, count: m.count })),
    parcel.pieces.map((p) => ({ kindId: p.kindId, kind: p.kind ?? p.name, count: 1 })),
  );
