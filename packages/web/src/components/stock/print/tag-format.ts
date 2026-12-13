import { gramsToUnits, unitsToGrams } from '@goldsmith/shared';
import { type StoneField, TAG_CONFIG } from './tag-config';
/** Stored units are 0.0001 g. */
const STORED_DECIMALS = 4;
/** Integer units rounded half up to `decimals`, returned as a count of 10^-decimals grams. */
function scaleUnits(units: number, decimals: number): number {
  if (decimals >= STORED_DECIMALS) return units * 10 ** (decimals - STORED_DECIMALS);
  const step = 10 ** (STORED_DECIMALS - decimals);
  return Math.floor((units + step / 2) / step);
}
/**
 * A stored gram string at `decimals` places, rounded half up on integers (12424.0000 -> 12424.000,
 * 0.0005 -> 0.001). A zero result is `zeroText`. A value below 1 keeps its leading zero. Anything that
 * is not a plain non-negative decimal of up to four places is returned unchanged; it never throws.
 */
export function formatTagWeight(g: string, decimals: number, zeroText: string): string {
  if (!/^\d+(\.\d+)?$/.test(g.trim())) return g;
  const parsed = gramsToUnits(g);
  if (!parsed.ok) return g;
  const scaled = scaleUnits(parsed.units, decimals);
  if (scaled === 0) return zeroText;
  const unit = 10 ** decimals;
  const whole = Math.floor(scaled / unit);
  if (decimals === 0) return String(whole);
  return `${whole}.${String(scaled % unit).padStart(decimals, '0')}`;
}
export interface StoneCell {
  abbr: string;
  text: string;
}
const norm = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();
/**
 * The printed stone cells. Each configured field sums the rows whose type has its stone type's name
 * (ignoring case and spacing), in integer units. left and right list every configured field, with
 * zero printing `zeroText`; extra lists only fields with a weight that does not round to zero.
 * A stone type that no field names is not printed: add it to `stoneFields` in tag-config.ts.
 */
export function stoneWeights(
  stones: readonly { type: string; weightG: string }[],
  fields: readonly StoneField[],
  decimals: number = TAG_CONFIG.weightDecimals,
  zeroText: string = TAG_CONFIG.zeroText,
): { left: StoneCell[]; right: StoneCell[]; extra: StoneCell[] } {
  const out: { left: StoneCell[]; right: StoneCell[]; extra: StoneCell[] } = { left: [], right: [], extra: [] };
  for (const field of fields) {
    const name = norm(field.stoneType);
    let units = 0;
    for (const row of stones) {
      if (norm(row.type) !== name) continue;
      const parsed = gramsToUnits(row.weightG);
      if (parsed.ok) units += parsed.units;
    }
    if (field.column === 'extra' && scaleUnits(units, decimals) === 0) continue;
    out[field.column].push({ abbr: field.abbr, text: formatTagWeight(unitsToGrams(units), decimals, zeroText) });
  }
  return out;
}
