/**
 * Parcel tag weight (EP-21-S15). The paper tags cut off a parcel are weighed on their own after
 * the parcel weighing. The weight is typed in a unit (milligrams unless the weigher picks
 * another) and stored as integer units of 0.0001 g, like every other weight. The conversion is
 * exact integer arithmetic: a figure finer than 0.0001 g is refused, never rounded.
 */
import type { WeightParse } from './weights.js';

export const TAG_WEIGHT_UNITS = ['mg', 'g', 'ct', 'kg'] as const;
export type TagWeightUnit = (typeof TAG_WEIGHT_UNITS)[number];
export const TAG_WEIGHT_DEFAULT_UNIT: TagWeightUnit = 'mg';
export const TAG_WEIGHT_UNIT_LABELS: Record<TagWeightUnit, string> = {
  mg: 'Milligrams (mg)',
  g: 'Grams (g)',
  ct: 'Carats (ct)',
  kg: 'Kilograms (kg)',
};
export const TAG_WEIGHT_MESSAGES = {
  enter: 'Enter the weight of the tags.',
  tooFine: 'That is finer than the scale can show. Use at most four decimals of a gram (0.1 mg).',
  tooBig: 'Tag weight is too large',
  notNumber: 'Enter the tag weight as a number, e.g. 5',
} as const;

/** Stored units (0.0001 g) in one of each unit: 1 mg = 10, 1 g = 10 000, 1 ct = 0.2 g = 2000, 1 kg = 10 000 000. */
const UNITS_PER: Record<TagWeightUnit, bigint> = { mg: 10n, g: 10000n, ct: 2000n, kg: 10000000n };

/** "5" mg -> 50 units. Digits with an optional fraction only: no sign, exponent or commas. */
export function tagWeightToUnits(value: string, unit: TagWeightUnit): WeightParse {
  const t = value.trim();
  if (t === '') return { ok: false, error: TAG_WEIGHT_MESSAGES.enter };
  const m = /^(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return { ok: false, error: TAG_WEIGHT_MESSAGES.notNumber };
  const [, intPart = '0', frac = ''] = m;
  const scaled = BigInt(intPart + frac) * UNITS_PER[unit];
  const divisor = 10n ** BigInt(frac.length);
  if (scaled % divisor !== 0n) return { ok: false, error: TAG_WEIGHT_MESSAGES.tooFine };
  const units = scaled / divisor;
  if (units > BigInt(Number.MAX_SAFE_INTEGER)) return { ok: false, error: TAG_WEIGHT_MESSAGES.tooBig };
  return { ok: true, units: Number(units) };
}
