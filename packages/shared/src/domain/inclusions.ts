/**
 * Itemised inclusions of a piece (EP-15-S9): stones, kemp, lac, pearls, each with a gram figure
 * in integer units of 0.0001 g and, for a type weighed in carats, the carat figure the karigar
 * wrote, in integer thousandths of a carat ("Emerald 3.100 cts" is 3100). The server converts
 * nothing between the two: how carats become grams is an open question (EP-15 section 17), so
 * both figures are typed and kept side by side. Only the gram figure reaches the match gate.
 */
import { unitsToGrams } from './weights.js';
/** Thousandths of a carat per carat. */
export const CARAT_UNITS_PER_CT = 1000;
export type CaratParse = { ok: true; units: number } | { ok: false; error: string };
/**
 * Exact conversion of a carat figure like "3.100" or "2.4" to thousandths (3100, 2400). Up to
 * three decimals; a sign, more decimals, commas or letters are refused, never rounded.
 */
export function caratsToThousandths(text: string): CaratParse {
  const m = /^(\d+)(?:\.(\d{1,3}))?$/.exec(text.trim());
  if (!m) return { ok: false, error: 'Enter carats with up to three decimals, e.g. 3.100' };
  const [, intPart, frac = ''] = m;
  const units = Number(intPart) * CARAT_UNITS_PER_CT + Number(frac.padEnd(3, '0'));
  if (!Number.isSafeInteger(units)) return { ok: false, error: 'Carats are too large' };
  return { ok: true, units };
}
/** Stored thousandths back to a three-decimal carat string: 3100 -> "3.100". */
export function thousandthsToCarats(units: number): string {
  if (!Number.isSafeInteger(units) || units < 0) throw new RangeError(`Carat units must be a non-negative integer: ${units}`);
  return `${Math.trunc(units / CARAT_UNITS_PER_CT)}.${String(units % CARAT_UNITS_PER_CT).padStart(3, '0')}`;
}
export interface InclusionRowView {
  label: string;
  weightUnits: number;
  caratUnits: number | null;
}
/** "Emerald 3.100 cts · 0.6200 g" for a carat row, "Lac and foil 1.1500 g" for a gram row. */
export function formatInclusion(row: InclusionRowView): string {
  const grams = `${unitsToGrams(row.weightUnits)} g`;
  return row.caratUnits === null ? `${row.label} ${grams}` : `${row.label} ${thousandthsToCarats(row.caratUnits)} cts · ${grams}`;
}
