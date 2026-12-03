import { capacityText, parseScaleFields, type ScaleField, trimGrams } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import type { ScaleItem } from '../parcels/scale-queries';
/** Every scale, retired ones too, for the owner's list (EP-14-S1). The picker reads the active ones only. */
export const allScalesQuery = defineQuery({ op: 'listScales', input: { pageSize: 200, includeRetired: true } });
/** A change shows in this list and in the picker, which are both read again once it is saved. */
const affects = () => [{ op: 'listScales' }, { op: 'readMyLastScale' }];
export const createScaleAction = defineAction({ op: 'createScale', affects });
export const updateScaleAction = defineAction({ op: 'updateScale', affects });
export const updateScaleStatusAction = defineAction({ op: 'updateScaleStatus', affects });
export const updateScaleAssignmentAction = defineAction({ op: 'updateScaleAssignment', affects });
/** The counter field's text as the value to send: empty clears the assignment (null), else the trimmed text. */
export const counterValue = (text: string): string | null => (text.trim() === '' ? null : text.trim());
/** What the form holds: the name and the two weights as the owner types them, in grams. */
export interface ScaleForm {
  name: string;
  readability: string;
  capacity: string;
}
export const EMPTY_SCALE_FORM: ScaleForm = { name: '', readability: '', capacity: '' };
/** An edit starts from the stored values, without trailing zeros ("0.0001", "600"). */
export const formOf = (scale: ScaleItem): ScaleForm => ({
  name: scale.name,
  readability: trimGrams(scale.readabilityG),
  capacity: trimGrams(scale.capacityG),
});
/** The first problem the server would find, for the field it belongs to; empty when the form is fine (EP-14-S3). */
export function formErrors(form: ScaleForm): Partial<Record<ScaleField, string>> {
  const parsed = parseScaleFields(form);
  return parsed.ok ? {} : { [parsed.field]: parsed.message };
}
/** "reads to 0.0001 g · up to 600 g" */
export const scaleLine = (scale: ScaleItem): string => `reads to ${trimGrams(scale.readabilityG)} g · up to ${capacityText(scale.capacityUnits)}`;
export const isScaleField = (field: string | undefined): field is ScaleField =>
  field === 'name' || field === 'readability' || field === 'capacity';
