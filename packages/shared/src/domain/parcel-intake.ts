/**
 * Parcel intake and tagging rules (EP-21): the sentences the parcel operations answer with, the
 * tray labels, the stage and next action of a parcel, the draft-age flag and the pure checks the
 * api and the web both run on arrival and tag input. Weights are integers of 0.0001 g
 * (STORED_UNITS_PER_G); every comparison is in integers.
 */
import type { ParcelStatus } from '../types/jewellery.js';
/** The sentences the parcel operations answer with (EP-21-S2 to S13, ported from transitions.ts). */
export const PARCEL_MESSAGES = {
  // Arrival (S2, S3, S4).
  weighFirst: 'Weigh the parcel first.',
  pickScale: 'Pick the scale this was weighed on.',
  parcelGrossRequired: 'Enter what the parcel weighs on the scale.',
  parcelStonesAboveGross: 'Stones cannot weigh more than the whole parcel.',
  // The weight slip on the tag: stones listed by type, and wax.
  stonesTotalMismatch: 'The stone weight must equal the total of the stones and wax listed.',
  stoneTypeTwice: 'List each kind of stone once.',
  listContents: 'List what is inside the parcel.',
  alreadyWeighed: 'This parcel has already been weighed.',
  taggingStarted: 'Tagging has started. Weighings can no longer change.',
  keepOneWeighing: 'A parcel keeps at least one weighing.',
  pickKarigar: 'Say which karigar it came from.',
  noJobSubtitle: 'Weigh the whole thing first, then say what is inside',
  // Tagging (S5, S6, S7).
  weighBeforeTagging: 'Weigh the parcel before tagging.',
  tagRequired: 'Give the piece a tag number.',
  nameRequired: 'Name the piece.',
  pieceGrossRequired: 'Enter what the piece weighs on the scale.',
  pieceStonesAboveGross: 'Stones cannot weigh more than the piece.',
  pickPieceScale: 'Pick the scale this piece was weighed on.',
  trayNotOnParcel: 'Pick a tray this parcel was weighed in.',
  photoNotYours: 'Pick a photo you uploaded that is not on another record.',
  // Checks (S8).
  confirmAllChecks: 'Confirm all three checks first.',
  sentBackRetagFirst: 'This piece was sent back. Re-tag it before checking.',
  reweighMatches: 'Matches',
  checkEveryPiece: 'Check every piece before releasing the parcel.',
  noSeparateQc: 'There is no separate QC manager.',
  // Freeze (S13).
  stopped: 'This parcel is stopped. Only the owner can start it again.',
  released: 'This parcel has been released.',
  checksPaused: 'This parcel is stopped, so checks are paused.',
} as const;
/** "Tray 14: the stones cannot weigh more than everything together." (S3 AC3). */
export const trayStonesAboveGrossMessage = (trayNo: number): string =>
  `Tray ${trayNo}: the stones cannot weigh more than everything together.`;
/** "Tray 3: enter what the tray weighs on the scale." */
export const trayGrossRequiredMessage = (trayNo: number): string => `Tray ${trayNo}: enter what the tray weighs on the scale.`;
/** "Tray 3: pick the scale this tray was weighed on." */
export const trayPickScaleMessage = (trayNo: number): string => `Tray ${trayNo}: pick the scale this tray was weighed on.`;
/** "BATCH-2026-044 is already weighed" (S2 AC5, the arrival screen's notice). */
export const alreadyWeighedNotice = (parcelCode: string): string => `${parcelCode} is already weighed`;
/** "All 4 Polki Kada · pair on the list are already tagged." (S5 AC3). */
export const kindFullMessage = (count: number, kind: string): string => `All ${count} ${kind} on the list are already tagged.`;
/** "All 4 Temple Haram · Chettinad on the list are already tagged. Pick another kind." (S11 AC2). */
export const kindFilledNotice = (count: number, kind: string): string => `${kindFullMessage(count, kind)} Pick another kind.`;
/** "<kind> is not on this parcel's list." (S5 AC3). */
export const kindNotOnListMessage = (kind: string): string => `${kind} is not on this parcel's list.`;
/** "<tag> is not in this parcel." (S8, S9). */
export const notInParcelMessage = (tagNo: string): string => `${tagNo} is not in this parcel.`;
/** "Sent back by Rajesh Verma" (S9 AC2). */
export const sentBackByLabel = (name: string): string => `Sent back by ${name}`;
/** "Deepak Rao is also on item 8" (S12 AC1). */
export const alsoOnItemLabel = (name: string, itemNo: number): string => `${name} is also on item ${itemNo}`;
/** A weighing's label: "Whole parcel" for a single reading, "Tray N" (1-based) when there are trays. */
export function trayLabel(trayNo: number, weighingCount: number): string {
  return weighingCount <= 1 ? 'Whole parcel' : `Tray ${trayNo}`;
}
/**
 * The number of items the manifest rows add up to ("That is 12 items to tag in the next step").
 * match.ts `manifestTotal` does the same for a prototype parcel.
 */
export function manifestItemCount(rows: readonly { count: number }[]): number {
  return rows.reduce((sum, r) => sum + r.count, 0);
}
export type ParcelStage = 1 | 2 | 3;
/** 1 = weigh (no weighings), 2 = tag (fewer pieces than the manifest), 3 = match (all tagged). */
export function parcelStage({ weighings, tagged, expected }: { weighings: number; tagged: number; expected: number }): ParcelStage {
  if (weighings === 0) return 1;
  return tagged < expected ? 2 : 3;
}
/** The parcels-in list's next action (S10 AC1, AC4), in the prototype's order. */
export function nextAction(stage: ParcelStage, status: ParcelStatus): 'Weigh it' | 'Keep tagging' | 'Match and release' | 'Open' {
  if (stage === 1) return 'Weigh it';
  if (status === 'stopped') return 'Open';
  return stage === 2 ? 'Keep tagging' : 'Match and release';
}
/** A draft piece waiting this many days flags its parcel (S10 AC2, delegated answer, FU-EP21-02). */
export const DRAFT_FLAG_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
/** "Draft for 3 days" once the oldest draft is DRAFT_FLAG_DAYS whole days old, else null. */
export function draftAgeLabel(oldestDraftAtMs: number | null, nowMs: number): string | null {
  if (oldestDraftAtMs === null) return null;
  const days = Math.floor((nowMs - oldestDraftAtMs) / DAY_MS);
  if (days < DRAFT_FLAG_DAYS) return null;
  return `Draft for ${days} days`;
}
/** A difference in 0.0001 g units as milligrams: 200 -> "20", 5 -> "0.5". */
function unitsToMg(units: number): string {
  const whole = Math.trunc(units / 10);
  const tenth = units % 10;
  return tenth === 0 ? String(whole) : `${whole}.${tenth}`;
}
/** "Matches", or "Differs by 20 mg. Send the tag back to be weighed again." (S8 AC1), exact in units. */
export function reweighText(tagUnits: number, reweighUnits: number): string {
  if (!Number.isSafeInteger(tagUnits) || !Number.isSafeInteger(reweighUnits)) {
    throw new RangeError(`Weight units must be integers: ${tagUnits}, ${reweighUnits}`);
  }
  if (tagUnits === reweighUnits) return PARCEL_MESSAGES.reweighMatches;
  return `Differs by ${unitsToMg(Math.abs(tagUnits - reweighUnits))} mg. Send the tag back to be weighed again.`;
}
export interface ArrivalWeighingInput {
  scaleId: string;
  grossUnits: number;
  stoneUnits: number;
}
/**
 * The first refusal of a set of weighings, or null: at least one, each with a scale, a gross above
 * 0 and stones from 0 up to gross. When the parcel is weighed in trays (`trays`, true by default
 * for two or more) each sentence names its tray, numbered from `firstTrayNo`. Whether the scale is
 * registered is the server's.
 */
export function checkWeighingsInput(
  weighings: readonly ArrivalWeighingInput[],
  { firstTrayNo = 1, trays = weighings.length > 1 }: { firstTrayNo?: number; trays?: boolean } = {},
): string | null {
  if (weighings.length === 0) return PARCEL_MESSAGES.weighFirst;
  for (const [i, w] of weighings.entries()) {
    const n = firstTrayNo + i;
    if (w.scaleId.trim() === '') return trays ? trayPickScaleMessage(n) : PARCEL_MESSAGES.pickScale;
    if (!(w.grossUnits > 0)) return trays ? trayGrossRequiredMessage(n) : PARCEL_MESSAGES.parcelGrossRequired;
    if (w.stoneUnits < 0 || w.stoneUnits > w.grossUnits) {
      return trays ? trayStonesAboveGrossMessage(n) : PARCEL_MESSAGES.parcelStonesAboveGross;
    }
  }
  return null;
}
/** The first refusal of an arrival (S2 AC3, S3 AC3), or null: the weighings, then at least one manifest row. */
export function checkArrivalInput(input: { weighings: readonly ArrivalWeighingInput[]; manifest: readonly unknown[] }): string | null {
  const refusal = checkWeighingsInput(input.weighings);
  if (refusal !== null) return refusal;
  if (input.manifest.length === 0) return PARCEL_MESSAGES.listContents;
  return null;
}
export interface TagInput {
  tagNo: string;
  name: string;
  grossUnits: number;
  stoneUnits: number;
  scaleId: string;
}
/** The first refusal of a tag's own fields (S5 AC5), or null, in the prototype's order. */
export function checkTagInput(t: TagInput): string | null {
  if (t.tagNo.trim() === '') return PARCEL_MESSAGES.tagRequired;
  if (t.name.trim() === '') return PARCEL_MESSAGES.nameRequired;
  if (!(t.grossUnits > 0)) return PARCEL_MESSAGES.pieceGrossRequired;
  if (t.stoneUnits < 0 || t.stoneUnits > t.grossUnits) return PARCEL_MESSAGES.pieceStonesAboveGross;
  if (t.scaleId.trim() === '') return PARCEL_MESSAGES.pickPieceScale;
  return null;
}
