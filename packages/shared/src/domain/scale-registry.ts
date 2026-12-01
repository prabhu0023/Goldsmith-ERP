/**
 * Scale registry rules (EP-14-S9, S10, S11). Integer-only: readability and capacity are units of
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
} as const;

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
