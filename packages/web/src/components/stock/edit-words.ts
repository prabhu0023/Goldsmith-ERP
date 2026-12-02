import { fmtG } from '@goldsmith/shared';
import type { EditableField } from '@goldsmith/shared';
/** The words for a piece field in an edit ("weight on the scale"). */
export const fieldWords: Record<EditableField, string> = {
  grossG: 'weight on the scale',
  stoneG: 'stone weight',
  stoneCount: 'stone count',
  purity: 'purity',
  huid: 'HUID',
  name: 'name',
};
/** The field in the owner's ask line: "TAG-8841 weight · 48.6500 → 48.6100 g". */
export const askFieldWords: Record<EditableField, string> = {
  grossG: 'weight',
  stoneG: 'stone weight',
  stoneCount: 'stone count',
  purity: 'purity',
  huid: 'HUID',
  name: 'name',
};
/** The field at the start of an edit history line: "Gross 48.6500 → 48.6100 g". */
export const historyFieldWords: Record<EditableField, string> = {
  grossG: 'Gross',
  stoneG: 'Stones',
  stoneCount: 'Stone count',
  purity: 'Purity',
  huid: 'HUID',
  name: 'Name',
};
/** The choices of "What should change?" on `edit-propose`. */
export const FIELD_CHOICES: { id: EditableField; label: string }[] = [
  { id: 'grossG', label: 'The tag weight' },
  { id: 'stoneG', label: 'The stone weight' },
  { id: 'stoneCount', label: 'The stone count' },
  { id: 'purity', label: 'The purity' },
  { id: 'huid', label: 'The HUID' },
  { id: 'name', label: 'The name' },
];
export const isWeightField = (f: string): f is 'grossG' | 'stoneG' => f === 'grossG' || f === 'stoneG';
/** A prototype-store value (a gram number for a weight). Only the prototype Decisions screen uses it. */
export const showValue = (f: EditableField, v: string | number): string => (isWeightField(f) ? `${fmtG(Number(v))} g` : String(v));
/**
 * Old and new value as the server sent them (grams already to four decimals): "48.6500 → 48.6100 g",
 * "4 → 5", "empty → 9X82K1".
 */
export function changeText(field: EditableField, from: string, to: string): string {
  const shown = (v: string) => v || 'empty';
  return `${shown(from)} → ${shown(to)}${isWeightField(field) ? ' g' : ''}`;
}
