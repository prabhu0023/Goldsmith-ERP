import { type OperationInput, REFERENCE_NOUN, type ReferenceList } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import type { ReferenceEntry } from './ReferencePicker';
/** What each list is called on the owner's screen (EP-15-S3). */
export const LIST_TITLES: Record<ReferenceList, string> = {
  categories: 'Categories',
  styles: 'Styles',
  purities: 'Purities',
  inclusionTypes: 'Inclusion types',
  specialties: 'Specialties',
  setTypes: 'Set types',
};
export const UNIT_LABELS = { g: 'grams', ct: 'carats' } as const;
/** An entry added by the owner. Every picker and the security log read the lists again. */
export const createReferenceEntryAction = defineAction({
  op: 'createReferenceEntry',
  affects: () => [{ op: 'listReference' }, { op: 'listAuditEntries' }],
});
/** A rename, move, retire or reactivate. A stale version refetches the list (the shared conflict rule). */
export const updateReferenceEntryAction = defineAction({
  op: 'updateReferenceEntry',
  affects: () => [{ op: 'listReference' }, { op: 'listAuditEntries' }],
});
/** A sub-type added by the owner under a category. The sub-type read and the security log are read again. */
export const createSubTypeAction = defineAction({
  op: 'createSubType',
  affects: () => [{ op: 'listSubTypes' }, { op: 'listAuditEntries' }],
});
/** A sub-type rename, move within its category, retire or reactivate. A stale version refetches the list. */
export const updateSubTypeAction = defineAction({
  op: 'updateSubType',
  affects: () => [{ op: 'listSubTypes' }, { op: 'listAuditEntries' }],
});
/** The line under an entry's name: "22K (916)", "weighed in carats", or nothing. */
export function entryDetail(list: ReferenceList, entry: ReferenceEntry): string | null {
  if (list === 'purities' && entry.fineness !== undefined) return `${entry.fineness} parts per thousand`;
  if (list === 'inclusionTypes' && entry.unit !== undefined) return `weighed in ${UNIT_LABELS[entry.unit]}`;
  return null;
}
/** The place (1 is first) one step up or down from `index`, or null at the end of the list. */
export function stepPosition(index: number, count: number, step: -1 | 1): number | null {
  const target = index + step;
  return target < 0 || target >= count ? null : target + 1;
}
/** The body of Create Reference entry for what the owner typed; the server checks every value. */
export function newEntryBody(list: ReferenceList, form: { name: string; fineness: string; unit: string }): OperationInput<'createReferenceEntry'> {
  if (list === 'purities') return { list, name: form.name, fineness: form.fineness.trim() === '' ? undefined : Number(form.fineness) };
  if (list === 'inclusionTypes') return { list, name: form.name, unit: form.unit === 'g' || form.unit === 'ct' ? form.unit : undefined };
  return { list, name: form.name };
}
/** The body of Update Reference entry. */
export type UpdateBody = OperationInput<'updateReferenceEntry'>;
/** "Add a category" */
export const addLabel = (list: ReferenceList): string => `Add a ${REFERENCE_NOUN[list]}`;
