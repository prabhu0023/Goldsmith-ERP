/**
 * The stone slip on a tag: one weight box per stone type in the owner's order, the Kundan-only
 * lines (real emerald, uncut, real ruby, setting pieces, wax) shown only for a Kundan piece. The
 * boxes and the wax add up to the stone weight, which is what gets taken off the gross. Pure, so
 * the form and its tests share one rule.
 */
import { gramsToUnits, unitsToGrams } from '@goldsmith/shared';
import type { ReferenceEntry } from '../reference/ReferencePicker';

export interface SlipType {
  id: string;
  name: string;
  kundanOnly: boolean;
}
/** The style name that opens the Kundan-only lines. */
export const isKundanStyle = (name: string | null | undefined): boolean => (name ?? '').trim().toLowerCase() === 'kundan';
/** Active gram-weighed stone types, in sort order; kept when `keep` names them (a re-tag of a retired type). */
export function slipTypes(entries: readonly ReferenceEntry[], keep: readonly string[] = []): SlipType[] {
  return entries
    .filter((e) => e.unit === 'g' && (e.status === 'active' || keep.includes(e.id)))
    .map((e) => ({ id: e.id, name: e.name, kundanOnly: e.kundanOnly === true }));
}
/** The types shown for this piece. */
export const visibleTypes = (types: readonly SlipType[], kundan: boolean): SlipType[] => types.filter((t) => kundan || !t.kundanOnly);
/** The filled lines of the shown types, in slip order, as the server's inclusion rows. */
export function slipRows(types: readonly SlipType[], values: Readonly<Record<string, string>>, kundan: boolean) {
  return visibleTypes(types, kundan)
    .filter((t) => (values[t.id] ?? '').trim() !== '')
    .map((t) => ({ inclusionTypeId: t.id, label: t.name, weightG: values[t.id].trim() }));
}
/** The sum of the filled shown lines plus the wax (Kundan only) in grams, or null when a figure is not a weight. */
export function slipTotal(types: readonly SlipType[], values: Readonly<Record<string, string>>, kundan: boolean, wax = ''): string | null {
  let units = 0;
  const figures = slipRows(types, values, kundan).map((r) => r.weightG);
  if (kundan && wax.trim() !== '') figures.push(wax.trim());
  for (const f of figures) {
    const p = gramsToUnits(f);
    if (!p.ok || p.units < 0) return null;
    units += p.units;
  }
  return unitsToGrams(units);
}
