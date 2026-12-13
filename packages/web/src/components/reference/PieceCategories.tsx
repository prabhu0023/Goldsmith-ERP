import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Card, Input, PageHeader, QueryBoundary } from '../ui';
import { createSubTypeAction, type UpdateBody, updateReferenceEntryAction, updateSubTypeAction } from './reference-admin';
import { AddEntry, EntryRow } from './ReferenceLists';
import { type ReferenceEntry, referenceQuery, type SubTypeEntry, subTypeQuery } from './ReferencePicker';
/**
 * The owner's piece categories (EP-15): every category with its sub-types, in the order the tag
 * form offers them. The owner adds, renames, moves, retires and reactivates both. Owner only on the
 * server; staff and a karigar see nothing here. It reads the same cached lists the pickers read, so
 * a change shows in the tag form on its next read.
 */
export function PieceCategories() {
  const { can } = useSession();
  const categories = useQuery(referenceQuery('categories'));
  const subTypes = useQuery(subTypeQuery());
  const updateCategory = useAction(updateReferenceEntryAction);
  const updateSub = useAction(updateSubTypeAction);
  if (!can('createSubType')) return null;
  const entries = categories.data?.entries ?? [];
  const all = subTypes.data?.entries ?? [];
  // EntryRow speaks the list update; a sub-type row sends the same change as Update Sub type.
  const subUpdate = {
    busy: updateSub.busy,
    run: (input: UpdateBody) => updateSub.run({ subTypeId: input.entryId, version: input.version, name: input.name, status: input.status, position: input.position }),
  };
  return (
    <div className="space-y-5">
      <PageHeader title="Piece categories" subtitle="The kinds of item a tag can have, and the sub-types under each. Retired ones stay on the pieces that hold them." />
      <Card>
        <AddEntry list="categories" />
      </Card>
      <QueryBoundary label="category list" query={categories}>
        <QueryBoundary label="sub-type list" query={subTypes}>
          <div className="space-y-4">
            {entries.map((category, index) => (
              <CategoryBlock
                key={category.id}
                category={category}
                index={index}
                count={entries.length}
                subTypes={all.filter((s) => s.categoryId === category.id)}
                updateCategory={updateCategory}
                updateSub={subUpdate}
              />
            ))}
          </div>
        </QueryBoundary>
      </QueryBoundary>
      <ActionError refusal={updateCategory.refusal} maybeNotSaved={updateCategory.maybeNotSaved} onRetry={() => void updateCategory.retry()} busy={updateCategory.busy} />
      <ActionError refusal={updateSub.refusal} maybeNotSaved={updateSub.maybeNotSaved} onRetry={() => void updateSub.retry()} busy={updateSub.busy} />
    </div>
  );
}
type Updater = Parameters<typeof EntryRow>[0]['update'];
function CategoryBlock({
  category,
  index,
  count,
  subTypes,
  updateCategory,
  updateSub,
}: {
  category: ReferenceEntry;
  index: number;
  count: number;
  subTypes: SubTypeEntry[];
  updateCategory: Updater;
  updateSub: Updater;
}) {
  return (
    <Card>
      <ul>
        <EntryRow list="categories" entry={category} index={index} count={count} update={updateCategory} />
      </ul>
      <div className="ml-10 border-l border-line pl-4">
        {subTypes.length === 0 && <p className="py-2 text-sm text-ink-3">No sub-types.</p>}
        <ul className="divide-y divide-line">
          {subTypes.map((sub, i) => (
            <EntryRow key={sub.id} list="categories" entry={sub} index={i} count={subTypes.length} update={updateSub} />
          ))}
        </ul>
        {category.status === 'active' && <AddSubType category={category} />}
      </div>
    </Card>
  );
}
function AddSubType({ category }: { category: ReferenceEntry }) {
  const create = useAction(createSubTypeAction);
  const [name, setName] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const result = await create.run({ categoryId: category.id, name });
    if (result.ok) setName('');
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 py-3">
      <div>
        <label htmlFor={`new-sub-type-${category.id}`} className="mb-1 block text-sm font-semibold text-ink-2">
          Sub-type of {category.name}
        </label>
        <Input id={`new-sub-type-${category.id}`} value={name} onChange={(e) => setName(e.target.value)} className="w-60" />
      </div>
      <ActionButton type="submit" variant="primary" busy={create.busy}>
        Add a sub-type
      </ActionButton>
      <div className="basis-full">
        <ActionError refusal={create.refusal} maybeNotSaved={create.maybeNotSaved} onRetry={() => void create.retry()} busy={create.busy} />
      </div>
    </form>
  );
}
