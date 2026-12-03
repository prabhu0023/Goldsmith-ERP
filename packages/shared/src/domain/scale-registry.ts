/**
 * Scale registry rules (EP-14-S3 to S7, S9 to S11). Integer-only: readability and capacity are units of
 * 0.0001 g (STORED_UNITS_PER_G), the same as every stored weight.
 *
 * Ceiling (G10, decided): a weighing on a scale may be off by half its readability, and half of
 * 0.0001 g is not a whole stored unit. So the ceiling is held as a whole count of 0.00005 g
 * half-steps, which is simply the sum of the readability units of every weighing (13 bench
 * weighings give 13). A gap is within the ceiling when 2 × |gap units| ≤ half-steps
 * (`withinCeiling`). The ceiling is shown exactly: four decimals when the count is even
 * ("0.0200"), a fifth only for a half-step ("0.00065").
 *
 * The prototype's `computeCeiling` and `UNITS_PER_G` in match.ts / weights.ts are unchanged.
 */
import { gramsToUnits, unitsToGrams } from './weights.js';

export const SCALE_MESSAGES = {
  unknownScale: 'Pick the scale this was weighed on.',
  name: 'Name the scale.',
  nameLong: 'Use a scale name of 80 characters or fewer.',
  readability: 'Enter the smallest step the scale reads.',
  readabilityDecimals: 'The smallest step can have at most four decimals, for example 0.0001.',
  capacity: 'Enter the heaviest load the scale can take, in grams.',
  capacityDecimals: 'The heaviest load can have at most four decimals, for example 600.',
  retired: 'Reactivate the scale before changing it.',
  counter: 'Name the counter this scale sits at, or clear the assignment.',
  counterLong: 'Use a counter name of 40 characters or fewer.',
} as const;
export const SCALE_NAME_MAX = 80;
export const COUNTER_NAME_MAX = 40;
export type ScaleField = 'name' | 'readability' | 'capacity';
/** What the owner types: the name and the two weights as grams text ("0.001", "200"). */
export interface ScaleFields {
  name: string;
  readability: string;
  capacity: string;
}
export type ScaleFieldsOutcome =
  | { ok: true; name: string; readabilityUnits: number; capacityUnits: number }
  | { ok: false; field: ScaleField; message: string };
/** Grams text above zero as integer units, or the sentence for the field (no rounding, EP-02-S2). */
function positiveUnits(text: string, empty: string, decimals: string): { ok: true; units: number } | { ok: false; message: string } {
  const typed = text.trim();
  if (/^\d+\.\d{5,}$/.test(typed)) return { ok: false, message: decimals };
  const parsed = gramsToUnits(typed);
  if (!parsed.ok || parsed.units <= 0) return { ok: false, message: empty };
  return { ok: true, units: parsed.units };
}
/**
 * The three fields of a scale as the server and the form both check them (EP-14-S3 AC2 to AC5),
 * in this order: name, smallest step, heaviest load. The first problem gives its sentence.
 */
export function parseScaleFields(fields: ScaleFields): ScaleFieldsOutcome {
  const name = fields.name.trim();
  if (name === '') return { ok: false, field: 'name', message: SCALE_MESSAGES.name };
  if (name.length > SCALE_NAME_MAX) return { ok: false, field: 'name', message: SCALE_MESSAGES.nameLong };
  const readability = positiveUnits(fields.readability, SCALE_MESSAGES.readability, SCALE_MESSAGES.readabilityDecimals);
  if (!readability.ok) return { ok: false, field: 'readability', message: readability.message };
  const capacity = positiveUnits(fields.capacity, SCALE_MESSAGES.capacity, SCALE_MESSAGES.capacityDecimals);
  if (!capacity.ok) return { ok: false, field: 'capacity', message: capacity.message };
  return { ok: true, name, readabilityUnits: readability.units, capacityUnits: capacity.units };
}
/** The counter as typed: trimmed text, or null to clear. Blank text is not a counter (EP-14-S8 AC4). */
export function parseCounter(text: string | null): { ok: true; counterKey: string | null } | { ok: false; message: string } {
  if (text === null) return { ok: true, counterKey: null };
  const counter = text.trim();
  if (counter === '') return { ok: false, message: SCALE_MESSAGES.counter };
  if (counter.length > COUNTER_NAME_MAX) return { ok: false, message: SCALE_MESSAGES.counterLong };
  return { ok: true, counterKey: counter };
}
/** The most open parcels a refusal names; the rest are counted. */
const NAMED_PARCELS = 5;
/**
 * The refusal for a change to a scale that open parcels have weighings on (EP-14-S6 AC3, S7):
 * "Bench balance is used by open parcel BATCH-2026-044. Change its smallest step once it is released."
 */
export function scaleInUseSentence(scaleName: string, parcelCodes: readonly string[], change: 'readability' | 'retire'): string {
  const shown = parcelCodes.slice(0, NAMED_PARCELS);
  const more = parcelCodes.length - shown.length;
  const named = more > 0 ? `${shown.join(', ')} and ${more} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown.join('');
  const one = parcelCodes.length === 1;
  const what = change === 'retire' ? 'Retire it' : 'Change its smallest step';
  return `${scaleName} is used by open ${one ? 'parcel' : 'parcels'} ${named}. ${what} once ${one ? 'it is' : 'they are'} released.`;
}

/** A scale as the registry holds it; `id` is the scale code ("SC-BENCH"). */
export interface RegistryScale {
  id: string;
  name: string;
  readabilityUnits: number;
  capacityUnits: number;
  status: 'active' | 'retired';
}

/** A count of 0.00005 g half-steps as exact grams: 13 -> "0.00065", 400 -> "0.0200". */
export function halfStepsToGrams(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`Half-steps must be a whole count: ${n}`);
  return n % 2 === 0 ? unitsToGrams(n / 2) : `${unitsToGrams((n - 1) / 2)}5`;
}

/** Drop trailing zeros and a bare dot: "0.0100" -> "0.01", "600.0000" -> "600". */
export function trimGrams(text: string): string {
  if (!text.includes('.')) return text;
  return text.replace(/0+$/, '').replace(/\.$/, '');
}

export interface RegistryCeilingRow {
  scaleId: string;
  name: string;
  readabilityG: string;
  halfStepG: string;
  count: number;
  halfSteps: number;
}

export interface RegistryCeiling {
  /** Whole count of 0.00005 g half-steps: Σ readability units over every weighing. */
  halfSteps: number;
  ceilingG: string;
  weighings: number;
  rows: RegistryCeilingRow[];
  line: string;
}

export type RegistryCeilingOutcome = { ok: true; ceiling: RegistryCeiling } | { ok: false; index: number; scaleId: string };

/**
 * The match ceiling for a set of weighings, from the registry (FR-14-9). Fails on the first
 * weighing whose scale is not in `scales`. A retired scale still counts: old weighings stay valid.
 */
export function ceilingFromRegistry(
  weighings: readonly { scaleId: string }[],
  scales: readonly RegistryScale[],
): RegistryCeilingOutcome {
  const byId = new Map(scales.map((s) => [s.id, s]));
  const counts = new Map<string, number>();
  for (let i = 0; i < weighings.length; i++) {
    const { scaleId } = weighings[i];
    if (!byId.has(scaleId)) return { ok: false, index: i, scaleId };
    counts.set(scaleId, (counts.get(scaleId) ?? 0) + 1);
  }
  const rows: RegistryCeilingRow[] = [...counts].map(([scaleId, count]) => {
    const scale = byId.get(scaleId) as RegistryScale;
    const r = scale.readabilityUnits;
    return {
      scaleId,
      name: scale.name,
      readabilityG: trimGrams(unitsToGrams(r)),
      halfStepG: trimGrams(halfStepsToGrams(r)),
      count,
      halfSteps: count * r,
    };
  });
  const readability = (row: RegistryCeilingRow) => (byId.get(row.scaleId) as RegistryScale).readabilityUnits;
  rows.sort((a, b) => readability(a) - readability(b) || (a.scaleId < b.scaleId ? -1 : a.scaleId > b.scaleId ? 1 : 0));
  const halfSteps = rows.reduce((sum, row) => sum + row.halfSteps, 0);
  const ceilingG = halfStepsToGrams(halfSteps);
  const n = weighings.length;
  let line: string;
  if (n === 0) line = 'No weighings yet';
  else if (rows.length === 1) line = `${n} weighing${n === 1 ? '' : 's'} × ½ × ${rows[0].readabilityG} g = ${ceilingG} g`;
  else line = `${rows.map((row) => `${row.count} × ${row.halfStepG}`).join(' + ')} = ${ceilingG} g`;
  return { ok: true, ceiling: { halfSteps, ceilingG, weighings: n, rows, line } };
}

/** The G10 comparison EP-23 uses: a gap (units of 0.0001 g) is within a ceiling of half-steps. */
export function withinCeiling(gapUnits: number, halfSteps: number): boolean {
  return 2 * Math.abs(gapUnits) <= halfSteps;
}

/** A capacity for people: "600 g", "30 kg" (1000 g and up, when it is whole kilograms). */
export function capacityText(units: number): string {
  if (units >= 10_000_000 && units % 1000 === 0) return `${trimGrams(unitsToGrams(units / 1000))} kg`;
  return `${trimGrams(unitsToGrams(units))} g`;
}

/** The warning for a weight above the scale's capacity (FR-14-12), or null. Never a refusal. */
export function capacityWarningUnits(scale: { name: string; capacityUnits: number }, weightUnits: number): string | null {
  if (weightUnits <= scale.capacityUnits) return null;
  const name = scale.name.charAt(0).toLowerCase() + scale.name.slice(1);
  return `The ${name} takes up to ${capacityText(scale.capacityUnits)}.`;
}

/** The same warning for typed text; text that is not a weight gives null (the field says why). */
export function capacityWarning(scale: { name: string; capacityUnits: number }, weightText: string): string | null {
  const parsed = gramsToUnits(weightText);
  return parsed.ok ? capacityWarningUnits(scale, parsed.units) : null;
}

/** The picker's default: the remembered scale while it is active, else the first active scale. */
export function pickerDefault(activeIds: readonly string[], lastScaleId: string | null): string | undefined {
  return lastScaleId !== null && activeIds.includes(lastScaleId) ? lastScaleId : activeIds[0];
}

/** A picker option: "Bench balance · 0.0001 g". */
export function scaleOptionLabel(name: string, readabilityUnits: number): string {
  return `${name} · ${trimGrams(unitsToGrams(readabilityUnits))} g`;
}
