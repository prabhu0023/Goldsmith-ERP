/**
 * Exact-match gate (EP-23). Integer-only: every weight is units of 0.0001 g, the ceiling is a
 * whole count of 0.00005 g half-steps (G10, `withinCeiling` in scale-registry.ts).
 *
 * A parcel is judged as one (G15 answered no). The gap is what the tags add up to minus what the
 * parcel weighed (short is negative), for gross, stones and net (net = gross − stones). The
 * verdict is `incomplete` until every item on the list is tagged, `exact` when every gap is 0,
 * `last_digit` when the worst gap is inside the ceiling and `mismatch` otherwise. Q5d default: a
 * last-digit gap is released by staff and logged; `LAST_DIGIT_POLICY` can treat it as a
 * mismatch instead (S5 AC5).
 *
 * Tag weight (EP-23-S15): the paper tags cut off the parcel are weighed apart. What the tags add
 * up to is the sum of the pieces plus that tag weight (`tagUnits`), added to gross and so to net;
 * stones are untouched. No tag weight counts as 0, so a parcel without one is judged as before.
 *
 * The prototype's `evaluateParcel` in match.ts (0.00001 g units) is unchanged.
 */
import { PARCEL_MESSAGES } from './parcel-intake.js';
import { halfStepsToGrams, withinCeiling } from './scale-registry.js';

export const MATCH_MESSAGES = {
  tagEveryItem: 'Tag every item on the list first.',
  weightsDisagree: 'The weights do not agree. Only the owner can clear this.',
  alreadyReleased: 'This parcel has already been released.',
  stopped: PARCEL_MESSAGES.stopped,
  onlyStoppedSendBack: 'Only a stopped parcel can be sent back.',
  onlyStoppedRecheck: 'Only a stopped parcel can have a tag re-checked.',
  onlyStoppedLoss: 'Only a stopped parcel needs this.',
  sentBack: 'This parcel was sent back; it is with the karigar.',
  clearProblemFirst: 'Clear the raised problem first.',
  lossReason: 'Say why this loss is acceptable. It is kept against your name.',
  noLossToAccept: 'This parcel does not have a loss to accept.',
  stoppedNotice: 'Stopped. Only the owner can clear it.',
  everythingMatches: 'Everything matches. Nothing needs the owner.',
  noEarlierParcels: 'No earlier parcels to compare with.',
  allWeighedUp: 'his earlier parcels all weighed up.',
  notHisNormal: 'This is not his normal polishing loss.',
  clearProblemScreen: 'Clear the raised problem first. The three ways out open once it is cleared.',
} as const;

export type GateVerdict = 'incomplete' | 'exact' | 'last_digit' | 'mismatch';
export type LastDigitPolicy = 'release_and_log' | 'treat_as_mismatch';
/** Q5d default: a gap above 0 and inside the ceiling is released by staff and logged. */
export const LAST_DIGIT_POLICY: LastDigitPolicy = 'release_and_log';

export interface GateWeight {
  grossUnits: number;
  stoneUnits: number;
}
export interface GateTriple {
  gross: number;
  stone: number;
  net: number;
}
export interface GateInput {
  /** The parcel's weighings (one for the whole parcel, or one per tray). */
  weighings: readonly GateWeight[];
  /** The parcel's tagged pieces (scrapped pieces left out by the caller). */
  pieces: readonly GateWeight[];
  /** Items on the parcel's list. */
  expected: number;
  /** Ceiling as a count of 0.00005 g half-steps. */
  halfSteps: number;
  /** Weight of the parcel's tags, units of 0.0001 g, added to the tags' gross. Default 0. */
  tagUnits?: number;
}
export interface GateEvaluation {
  verdict: GateVerdict;
  said: GateTriple;
  tags: GateTriple;
  /** tags − said; null while incomplete. */
  gap: GateTriple | null;
  /** The largest |gap| of the three; null while incomplete. */
  worst: number | null;
  tagged: number;
  expected: number;
}

const sum = (rows: readonly GateWeight[]): GateTriple => {
  let gross = 0;
  let stone = 0;
  for (const r of rows) {
    gross += r.grossUnits;
    stone += r.stoneUnits;
  }
  return { gross, stone, net: gross - stone };
};

/** The gate's verdict for a parcel. Pure and integer-only. */
export function evaluateGate(input: GateInput, policy: LastDigitPolicy = LAST_DIGIT_POLICY): GateEvaluation {
  const said = sum(input.weighings);
  const tagUnits = input.tagUnits ?? 0;
  if (!Number.isSafeInteger(tagUnits) || tagUnits < 0) throw new RangeError(`Tag weight must be a whole number of units: ${tagUnits}`);
  const pieceSum = sum(input.pieces);
  const tags = { gross: pieceSum.gross + tagUnits, stone: pieceSum.stone, net: pieceSum.gross + tagUnits - pieceSum.stone };
  const tagged = input.pieces.length;
  const { expected } = input;
  const base = { said, tags, tagged, expected };
  if (input.weighings.length === 0 || expected === 0 || tagged !== expected) {
    return { ...base, verdict: 'incomplete', gap: null, worst: null };
  }
  const gap = { gross: tags.gross - said.gross, stone: tags.stone - said.stone, net: tags.net - said.net };
  const worst = Math.max(Math.abs(gap.gross), Math.abs(gap.stone), Math.abs(gap.net));
  let verdict: GateVerdict;
  if (worst === 0) verdict = 'exact';
  else if (withinCeiling(worst, input.halfSteps)) verdict = policy === 'treat_as_mismatch' ? 'mismatch' : 'last_digit';
  else verdict = 'mismatch';
  return { ...base, verdict, gap, worst };
}

/** Hundredths of a milligram as text, trailing zeros dropped: 65 -> "0.65", 2000 -> "20". */
const hundredthsMg = (h: number): string => {
  const sign = h < 0 ? '-' : '';
  const abs = Math.abs(h);
  const whole = Math.trunc(abs / 100);
  const frac = String(abs % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return `${sign}${whole}${frac ? `.${frac}` : ''}`;
};

/** Units of 0.0001 g as milligrams: 1380 -> "138 mg", 4 -> "0.4 mg", 0 -> "0 mg". */
export function mgText(units: number): string {
  if (!Number.isSafeInteger(units)) throw new RangeError(`Weight units must be an integer: ${units}`);
  return `${hundredthsMg(units * 10)} mg`;
}

/** A count of 0.00005 g half-steps as milligrams: 13 -> "0.65 mg", 400 -> "20 mg". */
export function halfStepsMgText(halfSteps: number): string {
  if (!Number.isSafeInteger(halfSteps) || halfSteps < 0) throw new RangeError(`Half-steps must be a whole count: ${halfSteps}`);
  return `${hundredthsMg(halfSteps * 5)} mg`;
}

/** "Off by the last digit only · 0.4 mg, inside the 0.65 mg the scales could cause" */
export function lastDigitLine(worstUnits: number, halfSteps: number): string {
  return `Off by the last digit only · ${mgText(Math.abs(worstUnits))}, inside the ${halfStepsMgText(halfSteps)} the scales could cause`;
}

/** "The faint band is ±0.00065 g — all that 13 weighings of rounding could ever explain." */
export function bandLine(halfSteps: number, weighings: number): string {
  const what = `${weighings} weighing${weighings === 1 ? '' : 's'}`;
  return `The faint band is ±${halfStepsToGrams(halfSteps)} g — all that ${what} of rounding could ever explain.`;
}

/** "8 of 12 tagged" */
export function taggedLine(tagged: number, expected: number): string {
  return `${tagged} of ${expected} tagged`;
}

/** "Release 12 pieces into stock" */
export function releaseButtonLabel(pieces: number): string {
  return `Release ${pieces} piece${pieces === 1 ? '' : 's'} into stock`;
}

/** "Releasing also closes Mahesh Soni's job and settles the gold issued against it." */
export function settlesNote(karigarName: string): string {
  return `Releasing also closes ${karigarName}'s job and settles the gold issued against it.`;
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const countWord = (n: number): string => NUMBER_WORDS[n] ?? String(n);

export interface UsualLine {
  line: string;
  /** Today's gap is at least twice his usual: "This is not his normal polishing loss." */
  notHisNormal: boolean;
}

/**
 * Today's gap against the karigar's recent released gaps (S13, G4: the last six, newest first).
 * The usual is the average of |gap|; the ratio |today| / usual is floored, worked out in whole
 * numbers (|today| × count / Σ|gap|). Twice or more: "Today: 138 mg — over four times his usual."
 * (number words one to ten, digits above); else "Today: 31 mg — close to his usual.". A gap
 * above 0 when every earlier gap was 0: "Today: 138 mg — his earlier parcels all weighed up.",
 * not his normal. No history: "No earlier parcels to compare with."
 */
export function usualLine(todayUnits: number, lastGaps: readonly number[]): UsualLine {
  if (lastGaps.length === 0) return { line: MATCH_MESSAGES.noEarlierParcels, notHisNormal: false };
  const today = Math.abs(todayUnits);
  const total = lastGaps.reduce((a, g) => a + Math.abs(g), 0);
  const head = `Today: ${mgText(today)} —`;
  if (total === 0 && today > 0) return { line: `${head} ${MATCH_MESSAGES.allWeighedUp}`, notHisNormal: true };
  const ratio = total === 0 ? 0 : Math.floor((today * lastGaps.length) / total);
  if (ratio >= 2) return { line: `${head} over ${countWord(ratio)} times his usual.`, notHisNormal: true };
  return { line: `${head} close to his usual.`, notHisNormal: false };
}
