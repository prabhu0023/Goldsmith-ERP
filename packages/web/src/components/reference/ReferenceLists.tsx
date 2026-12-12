import { REFERENCE_LISTS, type ReferenceList } from '@goldsmith/shared';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ActionResult } from '../../query/action-controller';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Card, Input, Pill, QueryBoundary, Select } from '../ui';
import { addLabel, createReferenceEntryAction, entryDetail, LIST_TITLES, newEntryBody, stepPosition, type UpdateBody, updateReferenceEntryAction } from './reference-admin';
import { type ReferenceEntry, referenceQuery } from './ReferencePicker';
/**
 * The owner's list maintenance (EP-15-S3): pick a list, add an entry, rename it, move it up or
 * down, retire it or bring it back. Owner only on the server; staff do not see this section. It
 * reads the same cached list the pickers read, so a change shows in every picker on its next read.
 */
export function ReferenceLists() {
  const { can } = useSession();
  const [list, setList] = useState<ReferenceList>('categories');
  if (!can('createReferenceEntry')) return null;
  return (
    <section aria-label="Lists">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-3">Lists the forms pick from</h2>
      <Card>
        <label htmlFor="reference-list" className="mb-1 block text-sm font-semibold text-ink-2">
          List
        </label>
        <Select id="reference-list" value={list} onChange={(e) => setList(e.target.value as ReferenceList)} className="max-w-xs">
          {REFERENCE_LISTS.map((l) => (
            <option key={l} value={l}>
              {LIST_TITLES[l]}
            </option>
          ))}
        </Select>
        <ListEditor key={list} list={list} />
      </Card>
    </section>
  );
}
function ListEditor({ list }: { list: ReferenceList }) {
  const query = useQuery(referenceQuery(list));
  const update = useAction(updateReferenceEntryAction);
  const entries = query.data?.entries ?? [];
  return (
    <div className="mt-4">
      <AddEntry list={list} />
      <QueryBoundary label={`${LIST_TITLES[list].toLowerCase()} list`} query={query}>
        <ul className="mt-4 divide-y divide-line">
          {entries.map((entry, index) => (
            <EntryRow key={entry.id} list={list} entry={entry} index={index} count={entries.length} update={update} />
          ))}
        </ul>
      </QueryBoundary>
      <div className="mt-2">
        <ActionError refusal={update.refusal} maybeNotSaved={update.maybeNotSaved} onRetry={() => void update.retry()} busy={update.busy} />
      </div>
    </div>
  );
}
export function AddEntry({ list }: { list: ReferenceList }) {
  const create = useAction(createReferenceEntryAction);
  const [form, setForm] = useState({ name: '', fineness: '', unit: '' });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const result = await create.run(newEntryBody(list, form));
    if (result.ok) setForm({ name: '', fineness: '', unit: '' });
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <div>
        <label htmlFor={`new-${list}-name`} className="mb-1 block text-sm font-semibold text-ink-2">
          {list === 'purities' ? 'Label, for example 22K' : 'Name'}
        </label>
        <Input id={`new-${list}-name`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-60" />
      </div>
      {list === 'purities' && (
        <div>
          <label htmlFor="new-fineness" className="mb-1 block text-sm font-semibold text-ink-2">
            Fineness, parts per thousand
          </label>
          <Input id="new-fineness" inputMode="numeric" value={form.fineness} onChange={(e) => setForm({ ...form, fineness: e.target.value })} className="w-32 font-mono" />
        </div>
      )}
      {list === 'inclusionTypes' && (
        <div>
          <label htmlFor="new-unit" className="mb-1 block text-sm font-semibold text-ink-2">
            Weighed in
          </label>
          <Select id="new-unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
            <option value="">Pick a unit</option>
            <option value="g">grams</option>
            <option value="ct">carats</option>
          </Select>
        </div>
      )}
      <ActionButton type="submit" variant="primary" busy={create.busy}>
        {addLabel(list)}
      </ActionButton>
      <div className="basis-full">
        <ActionError refusal={create.refusal} maybeNotSaved={create.maybeNotSaved} onRetry={() => void create.retry()} busy={create.busy} />
      </div>
    </form>
  );
}
export function EntryRow({
  list,
  entry,
  index,
  count,
  update,
}: {
  list: ReferenceList;
  entry: ReferenceEntry;
  index: number;
  count: number;
  update: { run: (input: UpdateBody) => Promise<ActionResult<unknown>>; busy: boolean };
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const detail = entryDetail(list, entry);
  const retired = entry.status === 'retired';
  const send = (change: Partial<UpdateBody>) => update.run({ list, entryId: entry.id, version: entry.version, ...change });
  const up = stepPosition(index, count, -1);
  const down = stepPosition(index, count, 1);
  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (draft === null) return;
    const result = await send({ name: draft });
    if (result.ok) setDraft(null);
  };
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <span className="w-8 font-mono text-sm text-ink-3">{index + 1}</span>
      {draft === null ? (
        <span className="min-w-0 flex-1">
          <span className="text-[15px] font-semibold text-ink">{entry.name}</span>
          {detail && <span className="ml-2 text-sm text-ink-3">{detail}</span>}
          {retired && <Pill className="ml-2">Retired</Pill>}
        </span>
      ) : (
        <form onSubmit={rename} className="flex min-w-0 flex-1 items-center gap-2">
          <Input aria-label={`New name for ${entry.name}`} value={draft} onChange={(e) => setDraft(e.target.value)} className="w-60" />
          <ActionButton type="submit" variant="primary" busy={update.busy}>
            Save name
          </ActionButton>
          <ActionButton variant="ghost" onClick={() => setDraft(null)}>
            Cancel
          </ActionButton>
        </form>
      )}
      {draft === null && (
        <span className="flex flex-wrap gap-2">
          <ActionButton variant="secondary" size="sm" aria-label={`Move ${entry.name} up`} disabled={up === null} busy={update.busy} onClick={() => up !== null && void send({ position: up })}>
            Up
          </ActionButton>
          <ActionButton variant="secondary" size="sm" aria-label={`Move ${entry.name} down`} disabled={down === null} busy={update.busy} onClick={() => down !== null && void send({ position: down })}>
            Down
          </ActionButton>
          <ActionButton variant="secondary" size="sm" aria-label={`Rename ${entry.name}`} onClick={() => setDraft(entry.name)}>
            Rename
          </ActionButton>
          <ActionButton variant={retired ? 'secondary' : 'danger'} size="sm" aria-label={`${retired ? 'Reactivate' : 'Retire'} ${entry.name}`} busy={update.busy} onClick={() => void send({ status: retired ? 'active' : 'retired' })}>
            {retired ? 'Reactivate' : 'Retire'}
          </ActionButton>
        </span>
      )}
    </li>
  );
}
