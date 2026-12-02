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
export const isWeightField = (f: string): boolean => f === 'grossG' || f === 'stoneG';
export const showValue = (f: EditableField, v: string | number): string => (isWeightField(f) ? `${fmtG(Number(v))} g` : String(v));
