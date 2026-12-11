import { type OperationResult, purityOptionLabel, REFERENCE_NOUN, type ReferenceList } from '@goldsmith/shared';
import { useId } from 'react';
import { defineQuery } from '../../query/query-client';
import { useQuery } from '../../query/use-query';
import { QueryBoundary, Select } from '../ui';
/** One list entry as List Reference answers it; `id` is the entry code ("PUR-002"). */
export type ReferenceEntry = OperationResult<'listReference'>['entries'][number];
/**
 * The read behind every picker of `list` (EP-15-S5), through the EP-08 cache. It asks for the
 * retired entries too, only so that a record holding a retired entry can show it; a picker never
 * offers a retired entry for anything else.
 */
export const referenceQuery = (list: ReferenceList) => defineQuery({ op: 'listReference', input: { list, includeRetired: true } });
/** "22K (916)" for a purity, the name for any other entry. */
export const entryLabel = (e: ReferenceEntry): string =>
  e.label !== undefined && e.fineness !== undefined ? purityOptionLabel(e.label, e.fineness) : e.name;
/** A manifest kind offered on a tag: the entry and how many of it are still to tag. */
export interface LimitedEntry {
  id: string;
  remaining: number;
}
export interface ReferencePickerProps {
  list: ReferenceList;
  /** The entry code the record holds, or "" for none. */
  value: string;
  onChange: (code: string) => void;
  label: string;
  /** Offer only these entries, with how many are still to tag (the manifest on `parcel-tag`, BR-15-4). */
  limitTo?: readonly LimitedEntry[];
  error?: string;
}
/**
 * A select over one server list (EP-15-S5): active entries in the owner's sort order, sending the
 * entry code, never the words (BR-15-8). A retired entry the record already holds stays as the
 * current value, marked "(retired)"; no other retired entry is offered. Loading and a failed read
 * show the EP-08 states.
 */
export function ReferencePicker({ list, value, onChange, label, limitTo, error }: ReferencePickerProps) {
  const query = useQuery(referenceQuery(list));
  const selectId = useId();
  const noun = REFERENCE_NOUN[list];
  const entries = query.data?.entries ?? [];
  const remaining = new Map(limitTo?.map((l) => [l.id, l.remaining]));
  const offered = entries.filter((e) => e.status === 'active' && (limitTo === undefined || remaining.has(e.id)));
  const current = entries.find((e) => e.id === value);
  const retiredCurrent = current && current.status === 'retired' ? current : undefined;
  const optionText = (e: ReferenceEntry) => {
    const left = remaining.get(e.id);
    return left === undefined ? entryLabel(e) : `${entryLabel(e)} · ${left} of these still to tag`;
  };
  return (
    <QueryBoundary label={`${noun} list`} query={query}>
      {/* One block, so a grid of fields keeps the label above its own list. */}
      <div>
        <label htmlFor={selectId} className="mb-1 block text-sm font-semibold text-ink-2">
          {label}
        </label>
        <Select id={selectId} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined}>
          <option value="">Pick a {noun}</option>
          {retiredCurrent && <option value={retiredCurrent.id}>{`${entryLabel(retiredCurrent)} (retired)`}</option>}
          {offered.map((e) => (
            <option key={e.id} value={e.id}>
              {optionText(e)}
            </option>
          ))}
        </Select>
        {error && <p className="mt-1 text-[13px] font-semibold text-stop">{error}</p>}
      </div>
    </QueryBoundary>
  );
}
type ListPickerProps = Omit<ReferencePickerProps, 'list'>;
export const CategoryPicker = (props: ListPickerProps) => <ReferencePicker list="categories" {...props} />;
export const StylePicker = (props: ListPickerProps) => <ReferencePicker list="styles" {...props} />;
export const PurityPicker = (props: ListPickerProps) => <ReferencePicker list="purities" {...props} />;
export const InclusionTypePicker = (props: ListPickerProps) => <ReferencePicker list="inclusionTypes" {...props} />;
