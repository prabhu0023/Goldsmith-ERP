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
/** One sub-type as List Sub types answers it; `id` is its code ("SUB-002"), `categoryId` its category's code. */
export type SubTypeEntry = OperationResult<'listSubTypes'>['entries'][number];
/**
 * The read behind the sub-type picker and the owner's category screen, through the EP-08 cache. It
 * asks for every category's sub-types and the retired ones too, so a piece holding a retired
 * sub-type can show it; the picker keeps only the chosen category's active ones.
 */
export const subTypeQuery = () => defineQuery({ op: 'listSubTypes', input: { includeRetired: true } });
/** "22K (916)" for a purity, the name for any other entry. */
export const entryLabel = (e: ReferenceEntry): string =>
  e.label !== undefined && e.fineness !== undefined ? purityOptionLabel(e.label, e.fineness) : e.name;
/** A kind the parcel lists, offered on a tag: the entry and how many of it are still to tag. */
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
  /**
   * The entries the parcel's list names, with how many are still to tag (`parcel-tag`). They come first,
   * under `listedLabel`, and every other active entry follows under `otherLabel`. A retired entry among
   * the listed ones is offered too, marked "(retired)": the parcel lists it already.
   */
  listed?: readonly LimitedEntry[];
  listedLabel?: string;
  otherLabel?: string;
  error?: string;
}
/**
 * A select over one server list (EP-15-S5): active entries in the owner's sort order, sending the
 * entry code, never the words (BR-15-8). A retired entry the record already holds stays as the
 * current value, marked "(retired)"; no other retired entry is offered. Loading and a failed read
 * show the EP-08 states.
 */
export function ReferencePicker({ list, value, onChange, label, listed, listedLabel = 'On the list', otherLabel = 'Others', error }: ReferencePickerProps) {
  const query = useQuery(referenceQuery(list));
  const selectId = useId();
  const noun = REFERENCE_NOUN[list];
  const entries = query.data?.entries ?? [];
  const remaining = new Map(listed?.map((l) => [l.id, l.remaining]));
  const offered = entries.filter((e) => (listed === undefined ? e.status === 'active' : remaining.has(e.id)));
  const others = listed === undefined ? [] : entries.filter((e) => e.status === 'active' && !remaining.has(e.id));
  const current = entries.find((e) => e.id === value);
  const retiredCurrent = current && current.status === 'retired' && !remaining.has(current.id) ? current : undefined;
  const optionText = (e: ReferenceEntry) => {
    const left = remaining.get(e.id);
    const label = e.status === 'retired' ? `${entryLabel(e)} (retired)` : entryLabel(e);
    return left === undefined ? label : `${label} · ${left} of these still to tag`;
  };
  const option = (e: ReferenceEntry) => (
    <option key={e.id} value={e.id}>
      {optionText(e)}
    </option>
  );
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
          {listed === undefined ? (
            offered.map(option)
          ) : (
            <>
              {offered.length > 0 && <optgroup label={listedLabel}>{offered.map(option)}</optgroup>}
              {others.length > 0 && <optgroup label={otherLabel}>{others.map(option)}</optgroup>}
            </>
          )}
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

export interface SubTypePickerProps {
  /** The code of the category chosen above, or "" for none. */
  categoryId: string;
  /** The sub-type code the record holds, or "" for none. */
  value: string;
  onChange: (code: string) => void;
  label: string;
}
/**
 * A select over the sub-types of one category: the active ones in the owner's order, sending the
 * code. Choosing one is optional. A retired sub-type the record already holds stays as the current
 * value, marked "(retired)". It renders nothing when the category has no sub-type to offer and the
 * record holds none.
 */
export function SubTypePicker({ categoryId, value, onChange, label }: SubTypePickerProps) {
  const query = useQuery(subTypeQuery());
  const selectId = useId();
  if (categoryId === '') return null;
  const ofCategory = (query.data?.entries ?? []).filter((e) => e.categoryId === categoryId);
  const offered = ofCategory.filter((e) => e.status === 'active');
  const current = ofCategory.find((e) => e.id === value);
  const retiredCurrent = current && current.status === 'retired' ? current : undefined;
  if (query.data !== undefined && offered.length === 0 && !retiredCurrent) return null;
  return (
    <QueryBoundary label="sub-type list" query={query}>
      <div>
        <label htmlFor={selectId} className="mb-1 block text-sm font-semibold text-ink-2">
          {label}
        </label>
        <Select id={selectId} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">No sub-type</option>
          {retiredCurrent && <option value={retiredCurrent.id}>{`${retiredCurrent.name} (retired)`}</option>}
          {offered.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
      </div>
    </QueryBoundary>
  );
}
