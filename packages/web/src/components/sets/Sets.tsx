import { Layers } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createUploader } from '../../api/file-upload';
import { TagPicker, useSettled } from './TagPicker';
import { useQueryClient } from '../../query/QueryProvider';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { type ReferenceEntry, referenceQuery } from '../reference/ReferencePicker';
import { AddEntry } from '../reference/ReferenceLists';
import { CustomerPicker } from '../stock/StockOut';
import { NOT_FOUND_LINE, normalizeTag, notInStockLine, type SellerOption, sellerLabel, sellersQuery, splitRows, sumPureGold, usePieceReads } from '../stock/stock-out-queries';
import { linksById, photoLinksQuery, pieceQuery, stateWord } from '../stock/stock-queries';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, QueryBoundary, SectionLabel, Select, StatusChip } from '../ui';
import {
  addPieceToSetAction,
  applyAttention,
  createSetAction,
  groupMembersByProduct,
  groupSetsByType,
  isFiltered,
  NO_FILTERS,
  type SetFilters,
  type SortId,
  SORTS,
  sortSets,
  WEIGHT_RANGES,
  totalsLine,
  totalsOf,
  weightLine,
  missingLine,
  missingTags,
  PICTURE_ACCEPT,
  pieceCountWord,
  sumG,
  removePieceFromSetAction,
  removeSetImageAction,
  type SetItem,
  type SetMember,
  type SetRecord,
  sellSetAction,
  cardLine,
  setQuery,
  setsQuery,
  swapSetPieceAction,
} from './set-queries';

/**
 * Sets: group pieces under a name and a type (Bridal, Festival…) and sell the whole set as one
 * stock-out. A piece is in at most one set. Pieces go in by scanning or typing a tag; each member
 * shows its status now. A member that is no longer in stock stays in the set, shown with Remove and
 * Replace, because the sale is refused until every piece is in stock (the server names the tags).
 * The set types are the owner's list; only the owner sees "Add a set type". A sold set stays here
 * as history and cannot be changed. No prices.
 */
export function Sets() {
  const { route } = useNavigation();
  const [tab, setTab] = useState<'open' | 'sold'>('open');
  const [selected, setSelected] = useState<string | null>(route.params?.setId ?? null);
  const [making, setMaking] = useState(false);
  const [filters, setFilters] = useState<SetFilters>(NO_FILTERS);
  const [group, setGroup] = useState<'type' | 'none'>('type');
  const [sort, setSort] = useState<SortId>('newest');
  if (selected) return <SetDetail key={selected} id={selected} onBack={() => setSelected(null)} />;
  // Making a set is a page of its own: the form alone, with a way back to the list.
  if (making) {
    return (
      <div>
        <PageHeader
          title="Make a set"
          actions={
            <Button variant="secondary" onClick={() => setMaking(false)}>
              ← All sets
            </Button>
          }
        />
        <NewSet
          onMade={(id) => {
            setMaking(false);
            setTab('open');
            setSelected(id);
          }}
        />
      </div>
    );
  }
  return (
    <div>
      <PageHeader
        title="Sets"
        actions={
          <Button variant="primary" onClick={() => setMaking(true)}>
            Make a set
          </Button>
        }
      />
      <div className="mb-4 flex gap-2">
        <Button size="sm" variant={tab === 'open' ? 'primary' : 'secondary'} aria-pressed={tab === 'open'} onClick={() => setTab('open')}>
          Open
        </Button>
        <Button size="sm" variant={tab === 'sold' ? 'primary' : 'secondary'} aria-pressed={tab === 'sold'} onClick={() => setTab('sold')}>
          Sold
        </Button>
      </div>
      <FilterBar filters={filters} onChange={setFilters} group={group} onGroup={setGroup} sort={sort} onSort={setSort} />
      <SetGallery tab={tab} filters={filters} group={group} sort={sort} onPick={setSelected} />
    </div>
  );
}

/** What the filters in force say, in words: "Bridal · holding Haram · 50 to 100 g · needs attention". */
export function filterSummary(f: SetFilters, typeName: string | undefined, productName: string | undefined): string {
  return [
    f.typeId ? (typeName ?? f.typeId) : null,
    f.categoryId ? `holding ${productName ?? f.categoryId}` : null,
    f.range !== 'any' ? (WEIGHT_RANGES.find((r) => r.id === f.range)?.label ?? null) : null,
    f.attention ? 'needs attention' : null,
    f.text.trim() ? `matching "${f.text.trim()}"` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The filters of the sets page, each a dropdown to choose from: the set type, the kind of jewellery
 * a set holds, a weight band, "needs attention", the grouping and the sort. Only the search takes
 * typed words. What is in force is said in a line with one button to clear it.
 */
export function FilterBar({
  filters,
  onChange,
  group,
  onGroup,
  sort,
  onSort,
}: {
  filters: SetFilters;
  onChange: (f: SetFilters) => void;
  group: 'type' | 'none';
  onGroup: (g: 'type' | 'none') => void;
  sort: SortId;
  onSort: (s: SortId) => void;
}) {
  const types = useQuery(referenceQuery('setTypes'));
  const products = useQuery(referenceQuery('categories'));
  const typeEntries = (types.data?.entries ?? []).filter((t) => t.status === 'active' || t.id === filters.typeId);
  const productEntries = (products.data?.entries ?? []).filter((c) => c.status === 'active' || c.id === filters.categoryId);
  const set = (patch: Partial<SetFilters>) => onChange({ ...filters, ...patch });
  const summary = filterSummary(
    filters,
    typeEntries.find((t) => t.id === filters.typeId)?.name,
    productEntries.find((c) => c.id === filters.categoryId)?.name,
  );
  return (
    <Card className="mb-5">
      <div className="flex flex-col gap-4">
        <Field label="Find a set">
          <Input value={filters.text} onChange={(e) => set({ text: e.target.value })} placeholder="Type a set name, a tag number or a piece name" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Type of set">
            <Select value={filters.typeId} onChange={(e) => set({ typeId: e.target.value })}>
              <option value="">All types</option>
              {typeEntries.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
          {productEntries.length > 0 && (
            <Field label="Holding a piece of" hint="The kind of jewellery">
              <Select value={filters.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
                <option value="">Any kind</option>
                {productEntries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Weight of the set" hint="Pure gold: the weight on the scale less stones and pearls">
            <Select value={filters.range} onChange={(e) => set({ range: e.target.value as SetFilters['range'] })}>
              {WEIGHT_RANGES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Show" hint="A piece in a set can leave stock on its own">
            <Select value={filters.attention ? 'attention' : 'all'} onChange={(e) => set({ attention: e.target.value === 'attention' })}>
              <option value="all">All sets</option>
              <option value="attention">Needs attention</option>
            </Select>
          </Field>
          <Field label="Group by">
            <Select value={group} onChange={(e) => onGroup(e.target.value as 'type' | 'none')}>
              <option value="type">Type of set</option>
              <option value="none">One list</option>
            </Select>
          </Field>
          <Field label="Sort by">
            <Select value={sort} onChange={(e) => onSort(e.target.value as SortId)}>
              {SORTS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {summary && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-paper p-3 text-sm text-ink-2">
            <span>
              Showing: <span className="font-semibold text-ink">{summary}</span>
            </span>
            <Button size="sm" variant="quiet" onClick={() => onChange(NO_FILTERS)}>
              Clear all filters
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

/** The sets of one tab under the filters, grouped by type with each group's totals, or flat. */
function SetGallery({ tab, filters, group, sort, onPick }: { tab: 'open' | 'sold'; filters: SetFilters; group: 'type' | 'none'; sort: SortId; onPick: (id: string) => void }) {
  const settled = useSettled(filters);
  const list = useQuery(setsQuery(tab, settled));
  const types = useQuery(referenceQuery('setTypes'));
  const items = sortSets(applyAttention(list.data?.items ?? [], settled), sort);
  const photos = useQuery(photoLinksQuery(items.flatMap((s) => (s.coverFileId ? [s.coverFileId] : [])), 'thumbnail'));
  const urls = linksById(photos.data);
  const cards = (sets: readonly SetItem[]) => (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {sets.map((s) => (
        <li key={s.id}>
          <SetCard set={s} url={s.coverFileId ? urls.get(s.coverFileId) : undefined} onOpen={() => onPick(s.id)} />
        </li>
      ))}
    </ul>
  );
  const groups = groupSetsByType(items, (types.data?.entries ?? []).map((t) => t.id)).map((g) => ({ ...g, items: sortSets(g.items, sort) }));
  return (
    <QueryBoundary label="sets" query={list}>
      {items.length === 0 ? (
        <Card>
          <p className="text-[15px] text-ink-2">
            {isFiltered(settled) ? 'No set matches these filters.' : tab === 'open' ? 'No open sets yet. Press "Make a set" to start one.' : 'No set has been sold yet.'}
          </p>
        </Card>
      ) : (
        <div className="space-y-6">
          <p className="text-sm font-semibold text-ink-2">{totalsLine(totalsOf(items))}</p>
          {group === 'type' ? (
            groups.map((g) => (
              <section key={g.key} aria-label={`${g.name} sets`}>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
                  <h2 className="text-lg font-semibold text-ink">{g.name}</h2>
                  <p className="text-sm text-ink-2">{totalsLine(g)}</p>
                </div>
                {cards(g.items)}
              </section>
            ))
          ) : (
            cards(items)
          )}
          {list.data?.nextCursor && <p className="text-sm text-ink-3">Showing the newest {items.length} sets. Use the filters to narrow the list.</p>}
        </div>
      )}
    </QueryBoundary>
  );
}

/** A picture, or a quiet placeholder while there is none. */
function Picture({ url, alt, whole }: { url?: string; alt: string; /** Show the whole picture, not a cropped square. */ whole?: boolean }) {
  return url ? (
    <img src={url} alt={alt} className={`h-full w-full ${whole ? 'object-contain' : 'object-cover'}`} />
  ) : (
    <span className="flex h-full w-full items-center justify-center bg-paper text-ink-4" role="img" aria-label="No photo">
      <Layers size={28} aria-hidden />
    </span>
  );
}

export function SetCard({ set, url, onOpen }: { set: SetItem; url?: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="block w-full overflow-hidden rounded-xl border border-line bg-surface text-left transition hover:border-gold"
      aria-label={`Open ${set.name}`}
    >
      <span className="block aspect-[4/3] w-full overflow-hidden bg-paper">
        <Picture url={url} alt={`${set.name}, ${set.setType.name}`} />
      </span>
      <span className="block p-3">
        <span className="block text-[15px] font-semibold text-ink">{set.name}</span>
        <span className="block text-sm text-ink-3">
          <span className="font-mono">{set.id}</span> · {set.setType.name}
        </span>
        <span className={`mt-1 block text-sm ${set.unavailableCount > 0 ? 'font-semibold text-wait' : 'text-ink-2'}`}>{cardLine(set)}</span>
        <span className="mt-0.5 block font-mono text-sm tabular text-ink">{set.pureGoldG} g pure gold</span>
        <span className="block font-mono text-xs tabular text-ink-3">{set.grossG} g on the scale</span>
      </span>
    </button>
  );
}

/** The reason a piece cannot go into a new set, or null when it can: in stock and in no set. */
export function whyNotInSet(piece: { tagNo: string; status: string; set?: { id: string } | null }): string | null {
  if (piece.set) return `${piece.tagNo} is already in ${piece.set.id}.`;
  if (piece.status !== 'in_stock') return notInStockLine(piece.tagNo);
  return null;
}

/**
 * Make a set in one step: its name and type, the pieces (typed or scanned, each checked and listed
 * with its weight as it is added), and its pictures. Pressing the button makes the set, then puts
 * the pieces and the pictures in it. If the server refuses a piece or a picture after the set is
 * made, the set stays, the sentence says which, and one button opens it to finish.
 */
export function NewSet({ onMade }: { onMade: (id: string) => void }) {
  const { can } = useSession();
  const client = useQueryClient();
  const uploader = useRef(createUploader()).current;
  const types = useQuery(referenceQuery('setTypes'));
  const create = useAction(createSetAction);
  const addPiece = useAction(addPieceToSetAction);
  const [name, setName] = useState('');
  const [typeId, setTypeId] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [scanLine, setScanLine] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [pictures, setPictures] = useState<File[]>([]);
  const [working, setWorking] = useState(false);
  /** The set was made but something was refused: its code and the sentences, so nothing is lost. */
  const [partial, setPartial] = useState<{ id: string; lines: string[] } | null>(null);
  const active = (types.data?.entries ?? []).filter((e: ReferenceEntry) => e.status === 'active');
  const reads = usePieceReads(tags);
  const { listed, loading } = splitRows(tags, reads);
  const photos = useQuery(photoLinksQuery(listed.flatMap((p) => (p.photoFileIds[0] ? [p.photoFileIds[0]] : [])), 'thumbnail'));
  const urls = linksById(photos.data);
  const previews = useMemo(() => pictures.map((f) => URL.createObjectURL(f)), [pictures]);
  useEffect(
    () => () => {
      for (const u of previews) URL.revokeObjectURL(u);
    },
    [previews],
  );
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    setPictures((now) => [...now, ...files]);
  };
  /** Check a typed or picked tag and list it; true when it was added. */
  const addTag = async (text: string): Promise<boolean> => {
    const typed = normalizeTag(text);
    if (!typed || checking) return false;
    setScanLine(null);
    if (tags.includes(typed)) return true;
    setChecking(true);
    const def = pieceQuery(typed);
    await client.refetch(def);
    const snap = client.getSnapshot(def);
    setChecking(false);
    if (!snap.data) {
      setScanLine(snap.error?.code === 'not_found' ? NOT_FOUND_LINE : (snap.error?.message ?? 'Could not look that tag up. Try again.'));
      return false;
    }
    const why = whyNotInSet(snap.data.piece);
    if (why) {
      setScanLine(why);
      return false;
    }
    setTags((now) => [...now, snap.data?.piece.tagNo ?? typed]);
    return true;
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const result = await create.run({ name, setTypeId: typeId });
    if (!result.ok) return;
    const id = result.data.id;
    setWorking(true);
    const lines: string[] = [];
    for (const tagNo of listed.map((p) => p.tagNo)) {
      const added = await addPiece.run({ setId: id, tagNo });
      if (!added.ok) lines.push(added.message);
    }
    for (const file of pictures) {
      const answer = await uploader.upload(file, { name: file.name || 'picture', purpose: 'image', target: { ownerType: 'piece_set', ownerId: id, role: 'photo' } });
      if (!answer.ok) {
        lines.push(`${file.name || 'A picture'}: ${answer.message}`);
        break;
      }
    }
    setWorking(false);
    await Promise.all(client.refetchNow([{ op: 'readSet' }, { op: 'listSets' }]));
    setName('');
    setTags([]);
    setPictures([]);
    if (lines.length > 0) setPartial({ id, lines });
    else onMade(id);
  };
  const total = sumPureGold(listed.map((p) => p.pureGoldG));
  const gross = sumG(listed.map((p) => p.grossG));
  const busy = create.busy || working;
  return (
    <Card>
      <form onSubmit={submit} className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name of the set">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Meena bridal set" />
          </Field>
          <Field label="Type of set">
            <Select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              <option value="">Pick a set type</option>
              {active.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <section aria-label="Pieces of the set">
          <SectionLabel className="mb-2">Pieces in the set</SectionLabel>
          {listed.length > 0 && (
            <ul className="mb-3 divide-y divide-line rounded-lg border border-line">
              {listed.map((p) => (
                <li key={p.tagNo} className="flex flex-wrap items-center gap-3 p-2">
                  <span className="block h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-paper">
                    <Picture url={p.photoFileIds[0] ? urls.get(p.photoFileIds[0]) : undefined} alt={`${p.name}, ${p.tagNo}`} />
                  </span>
                  <div className="min-w-[10rem] flex-1">
                    <p className="text-[15px] font-semibold text-ink">{p.name}</p>
                    <p className="text-sm text-ink-3">
                      <span className="font-mono">{p.tagNo}</span> · {p.purity ?? 'purity not recorded'}
                    </p>
                  </div>
                  <p className="text-right font-mono text-sm tabular text-ink">
                    {p.pureGoldG} g pure gold
                    <span className="block text-xs text-ink-3">{p.grossG} g on the scale</span>
                  </p>
                  <Button size="sm" variant="ghost" aria-label={`Leave ${p.tagNo} out`} onClick={() => setTags((now) => now.filter((t) => t !== p.tagNo))}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {loading.length > 0 && <p className="mb-2 text-sm text-ink-2">Reading {loading.join(', ')}…</p>}
          <TagPicker label="Add a piece by its tag" taken={tags} onAdd={addTag} busy={checking} />
          {scanLine && (
            <div className="mt-2">
              <Notice tone="stop">{scanLine}</Notice>
            </div>
          )}
          <p className="mt-2 text-sm text-ink-2">{listed.length === 0 ? 'No pieces yet. You can also add them after the set is made.' : `${weightLine({ pieces: listed.length, grossG: gross, pureGoldG: total ?? '0.0000' })}`}</p>
        </section>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[13px] font-semibold text-ink-2">Pictures of the set · optional</span>
            <label className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-line-2 bg-surface px-3 text-sm font-semibold text-ink hover:bg-paper">
              Add pictures
              <input type="file" accept={PICTURE_ACCEPT} multiple className="sr-only" onChange={pick} disabled={busy} />
            </label>
          </div>
          {pictures.length > 0 && (
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {pictures.map((f, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the same file may be picked twice, so the position is part of its identity
                <li key={`${f.name}-${f.size}-${i}`} className="overflow-hidden rounded-lg border border-line bg-surface">
                  <div className="aspect-[4/3] w-full bg-paper">
                    <img src={previews[i]} alt={`To add, number ${i + 1}: ${f.name}`} className="h-full w-full object-contain" />
                  </div>
                  <div className="flex items-center justify-between p-1.5">
                    <span className="text-xs text-ink-3">{i === 0 ? 'Cover' : `Picture ${i + 1}`}</span>
                    <Button size="sm" variant="ghost" aria-label={`Leave out picture ${i + 1}`} onClick={() => setPictures((now) => now.filter((_, j) => j !== i))}>
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-[13px] text-ink-3">The first picture is the set's cover. You can add more later.</p>
        </div>
        <ActionError refusal={create.refusal} maybeNotSaved={create.maybeNotSaved} onRetry={() => void create.retry()} busy={create.busy} />
        {partial && (
          <div className="space-y-2">
            <Notice tone="wait">
              {partial.id} was made, but not everything was added. {partial.lines.join(' ')}
            </Notice>
            <Button size="sm" onClick={() => onMade(partial.id)}>
              Open {partial.id} and finish
            </Button>
          </div>
        )}
        <ActionButton type="submit" variant="primary" size="lg" busy={busy}>
          {listed.length > 0 ? `Make the set with ${pieceCountWord(listed.length)}` : 'Make the set'}
        </ActionButton>
      </form>
      {can('createReferenceEntry') && (
        <div className="mt-5 border-t border-line pt-4">
          <p className="mb-2 text-sm font-semibold text-ink-2">Not on the list? Add a set type</p>
          <AddEntry list="setTypes" />
        </div>
      )}
    </Card>
  );
}
/** One set on its own page: its pieces as picture cards (the ones needing attention first), the sale and adding. */
export function SetDetail({ id, onBack }: { id: string; onBack?: () => void }) {
  const read = useQuery(setQuery(id));
  return (
    <div>
      {onBack && (
        <Button variant="quiet" className="-ml-3 mb-2" onClick={onBack}>
          ← All sets
        </Button>
      )}
      <QueryBoundary label="set" query={read}>
        {read.data && <SetBody set={read.data.set} />}
      </QueryBoundary>
    </div>
  );
}

/** Pieces that need attention (not in stock) first, then the rest in the order they were added. */
export const orderedMembers = (members: readonly SetMember[]): SetMember[] =>
  [...members].sort((a, b) => Number(a.status === 'in_stock') - Number(b.status === 'in_stock'));

function SetBody({ set }: { set: SetRecord }) {
  const open = set.status === 'open';
  const missing = open ? missingTags(set.members) : [];
  const [sold, setSold] = useState<string | null>(null);
  const [byProduct, setByProduct] = useState(false);
  const photos = useQuery(photoLinksQuery(set.members.flatMap((m) => (m.photoFileId ? [m.photoFileId] : [])), 'display'));
  const urls = linksById(photos.data);
  return (
    <div className="grid gap-5 lg:grid-cols-[1.7fr_1fr]">
      <div className="space-y-5">
        <SetPictures set={set} />
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold text-ink">{set.name}</h2>
              <p className="text-sm text-ink-3">
                <span className="font-mono">{set.id}</span> · {set.setType.name} · {weightLine({ pieces: set.pieceCount, grossG: set.grossG, pureGoldG: set.pureGoldG })}
                {open ? '' : ` · sold as ${set.stockOutId ?? 'a stock-out'}`}
              </p>
            </div>
            <StatusChip tone={open ? 'live' : 'closed'} label={open ? 'Open' : 'Sold'} />
          </div>
          {sold && (
            <div className="mt-3">
              <Notice tone="live">
                Done. {set.id} is sold as {sold}. Its pieces are out and locked.
              </Notice>
            </div>
          )}
          {!open && <p className="mt-3 text-sm text-ink-2">Sold as {set.stockOutId}. A sold set stays here as a record. It cannot be changed.</p>}
          {open && missing.length > 0 && (
            <div className="mt-4" role="alert">
              <Notice tone="wait">{missingLine(missing)}</Notice>
            </div>
          )}
          {set.members.length === 0 ? (
            <p className="mt-4 text-[15px] text-ink-2">No pieces yet. Scan a tag or type it below.</p>
          ) : (
            <>
              <div className="mt-4 flex items-center justify-end gap-2">
                <label htmlFor="group-pieces" className="text-sm font-semibold text-ink-2">
                  Group by
                </label>
                <Select id="group-pieces" value={byProduct ? 'product' : 'none'} onChange={(e) => setByProduct(e.target.value === 'product')} className="max-w-[12rem]">
                  <option value="none">Attention first</option>
                  <option value="product">Product</option>
                </Select>
              </div>
              {byProduct ? (
                <div className="mt-3 space-y-5">
                  {groupMembersByProduct(set.members).map((g) => (
                    <section key={g.product} aria-label={`${g.product} pieces`}>
                      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
                        <h3 className="text-[15px] font-semibold text-ink">{g.product}</h3>
                        <p className="text-sm text-ink-2">{weightLine(g)}</p>
                      </div>
                      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {orderedMembers(g.members).map((m) => (
                          <li key={m.tagNo}>
                            <MemberCard setId={set.id} member={m} url={m.photoFileId ? urls.get(m.photoFileId) : undefined} editable={open} />
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
                <ul className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {orderedMembers(set.members).map((m) => (
                    <li key={m.tagNo}>
                      <MemberCard setId={set.id} member={m} url={m.photoFileId ? urls.get(m.photoFileId) : undefined} editable={open} />
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>
        {open && (
          <Card>
            <SectionLabel className="mb-1">Add pieces</SectionLabel>
            <AddPiece setId={set.id} members={set.members.map((m) => m.tagNo)} />
          </Card>
        )}
      </div>
      <div>{open && set.members.length > 0 && <SellSet set={set} onSold={setSold} />}</div>
    </div>
  );
}

/**
 * The set's own pictures, shown whole. An open set takes more (several at once) and lets one be
 * taken off; a sold set shows what it has. With none, the sets page shows the first piece's photo.
 */
function SetPictures({ set }: { set: SetRecord }) {
  const client = useQueryClient();
  const uploader = useRef(createUploader()).current;
  const remove = useAction(removeSetImageAction);
  const [line, setLine] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const open = set.status === 'open';
  const links = useQuery(photoLinksQuery(set.images.map((i) => i.fileId), 'display'));
  const urls = linksById(links.data);
  if (!open && set.images.length === 0) return null;
  const picked = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (files.length === 0) return;
    setLine(null);
    setUploading(true);
    for (const file of files) {
      const answer = await uploader.upload(file, { name: file.name || 'picture', purpose: 'image', target: { ownerType: 'piece_set', ownerId: set.id, role: 'photo' } });
      if (!answer.ok) {
        setLine(`${file.name || 'The picture'}: ${answer.message}`);
        break;
      }
    }
    setUploading(false);
    await Promise.all(client.refetchNow([{ op: 'readSet' }, { op: 'listSets' }]));
  };
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <SectionLabel>Pictures of the set</SectionLabel>
        {open && (
          <label className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-line-2 bg-surface px-3 text-sm font-semibold text-ink hover:bg-paper">
            {uploading ? 'Uploading…' : 'Add pictures'}
            <input type="file" accept={PICTURE_ACCEPT} multiple className="sr-only" onChange={(e) => void picked(e)} disabled={uploading} />
          </label>
        )}
      </div>
      {set.images.length === 0 ? (
        <p className="text-[15px] text-ink-2">No picture of the whole set yet. Add one and it becomes the set's cover. Until then the cover is the first piece's photo.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {set.images.map((img, i) => (
            <li key={img.attachmentId} className="overflow-hidden rounded-xl border border-line bg-surface">
              <div className="aspect-[4/3] w-full bg-paper">
                <Picture url={urls.get(img.fileId)} alt={`${set.name}, picture ${i + 1} of ${set.images.length}`} whole />
              </div>
              {open && (
                <div className="flex items-center justify-between p-2">
                  <span className="text-sm text-ink-3">{i === 0 ? 'Cover' : `Picture ${i + 1}`}</span>
                  <ActionButton size="sm" variant="ghost" aria-label={`Remove picture ${i + 1}`} busy={remove.busy} onClick={() => void remove.run({ attachmentId: img.attachmentId })}>
                    Remove
                  </ActionButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {line && (
        <div className="mt-3">
          <Notice tone="stop">{line}</Notice>
        </div>
      )}
      <ActionError refusal={remove.refusal} maybeNotSaved={remove.maybeNotSaved} onRetry={() => void remove.retry()} busy={remove.busy} />
    </Card>
  );
}

/** One piece of a set: its picture, tag, purity, pure gold and status; one out of stock carries Remove and Replace. */
function MemberCard({ setId, member, url, editable }: { setId: string; member: SetMember; url?: string; editable: boolean }) {
  const remove = useAction(removePieceFromSetAction);
  const gone = member.status !== 'in_stock';
  return (
    <div className={`overflow-hidden rounded-xl border bg-surface ${gone && editable ? 'border-wait' : 'border-line'}`}>
      <div className="aspect-square w-full overflow-hidden bg-paper">
        <Picture url={url} alt={`${member.name}, ${member.tagNo}`} />
      </div>
      <div className="space-y-2 p-3">
        <div>
          <p className="text-[15px] font-semibold text-ink">{member.name}</p>
          <p className="text-sm text-ink-3">
            <span className="font-mono">{member.tagNo}</span> · {member.purity ?? 'purity not recorded'}
            <br />
            <span className="font-mono tabular">{member.pureGoldG} g pure gold · {member.grossG} g on the scale</span>
          </p>
        </div>
        <StatusChip kind="piece" value={member.status} label={stateWord(member.status)} />
        {editable && gone && <FixMember setId={setId} tagNo={member.tagNo} />}
        {editable && !gone && (
          <>
            <ActionButton size="sm" variant="ghost" aria-label={`Take ${member.tagNo} out of the set`} busy={remove.busy} onClick={() => void remove.run({ setId, tagNo: member.tagNo })}>
              Remove
            </ActionButton>
            <ActionError refusal={remove.refusal} maybeNotSaved={remove.maybeNotSaved} onRetry={() => void remove.retry()} busy={remove.busy} />
          </>
        )}
      </div>
    </div>
  );
}

/** Remove a piece, or replace it with another typed or scanned tag. */
function FixMember({ setId, tagNo }: { setId: string; tagNo: string }) {
  const remove = useAction(removePieceFromSetAction);
  const swap = useAction(swapSetPieceAction);
  const [replacing, setReplacing] = useState(false);
  const [other, setOther] = useState('');
  const replace = async (e: FormEvent) => {
    e.preventDefault();
    const result = await swap.run({ setId, removeTagNo: tagNo, addTagNo: other });
    if (result.ok) setOther('');
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <ActionButton size="sm" variant="danger" aria-label={`Remove ${tagNo}`} busy={remove.busy} onClick={() => void remove.run({ setId, tagNo })}>
          Remove
        </ActionButton>
        <Button size="sm" aria-label={`Replace ${tagNo}`} aria-expanded={replacing} onClick={() => setReplacing(!replacing)}>
          Replace
        </Button>
      </div>
      {replacing && (
        <form onSubmit={replace} className="flex flex-wrap items-end gap-2">
          <Field label={`Replace ${tagNo} with`} className="min-w-[12rem] flex-1">
            <Input value={other} onChange={(e) => setOther(e.target.value)} placeholder="TAG-8841" className="font-mono" />
          </Field>
          <ActionButton type="submit" variant="primary" busy={swap.busy} aria-label={`Swap in the new piece for ${tagNo}`}>
            Swap it in
          </ActionButton>
        </form>
      )}
      <ActionError refusal={remove.refusal} maybeNotSaved={remove.maybeNotSaved} onRetry={() => void remove.retry()} busy={remove.busy} />
      <ActionError refusal={swap.refusal} maybeNotSaved={swap.maybeNotSaved} onRetry={() => void swap.retry()} busy={swap.busy} />
    </div>
  );
}

/** Add one piece by typing its tag, or by picking it from the tagged pieces in stock; the server checks it is in stock and in no other set. */
function AddPiece({ setId, members }: { setId: string; members: readonly string[] }) {
  const add = useAction(addPieceToSetAction);
  const onAdd = async (tagNo: string): Promise<boolean> => (await add.run({ setId, tagNo })).ok;
  return (
    <div className="mt-2">
      <TagPicker label="Add a piece by its tag" taken={members} onAdd={onAdd} busy={add.busy} />
      <div className="mt-2">
        <ActionError refusal={add.refusal} maybeNotSaved={add.maybeNotSaved} onRetry={() => void add.retry()} busy={add.busy} />
      </div>
    </div>
  );
}

/** The sale record for the whole set; the lead and the customer are optional. */
function SellSet({ set, onSold }: { set: SetRecord; onSold: (stockOutId: string) => void }) {
  const { user } = useSession();
  const sellers = useQuery(sellersQuery);
  const sell = useAction(sellSetAction);
  const [sellerPick, setSellerPick] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [leadId, setLeadId] = useState('');
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const options: Pick<SellerOption, 'userId' | 'name'>[] = sellers.data?.items.length ? sellers.data.items : [{ userId: user.userId, name: user.name }];
  const sellerId = sellerPick ?? user.userId;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const lead = leadId.trim();
    const result = await sell.run({
      setId: set.id,
      sellerId,
      reference,
      invoiceNo,
      ...(lead ? { leadId: lead } : {}),
      ...(customer ? { customerId: customer.id } : {}),
    });
    if (result.ok) {
      onSold(result.data.id);
      setReference('');
      setInvoiceNo('');
      setLeadId('');
      setCustomer(null);
    }
  };
  return (
    <Card>
      <SectionLabel className="mb-3">Sell the whole set</SectionLabel>
      <form onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Who sold it">
            <Select value={sellerId} onChange={(e) => setSellerPick(e.target.value)}>
              {options.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {sellerLabel(m.name)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reference number">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="REF-2026-1182" className="font-mono" />
          </Field>
          <Field label="Tax invoice number · from your billing book" hint="A reference only. This app does not hold the amount." className="sm:col-span-2">
            <Input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} placeholder="INV-2026-0855" className="font-mono" />
          </Field>
          <Field label="Lead · optional" hint="Only if this sale is for a lead. Every piece must be linked to it." className="sm:col-span-2">
            <Input value={leadId} onChange={(e) => setLeadId(e.target.value)} placeholder="LD-2026-213" className="font-mono" />
          </Field>
        </div>
        <CustomerPicker customer={customer} required={false} onPick={setCustomer} />
        <div className="mt-4">
          <ActionError refusal={sell.refusal} maybeNotSaved={sell.maybeNotSaved} onRetry={() => void sell.retry()} busy={sell.busy} />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-2">
            {set.pieceCount} {set.pieceCount === 1 ? 'piece' : 'pieces'} leave together as one stock-out
          </p>
          <ActionButton type="submit" variant="primary" size="lg" busy={sell.busy}>
            Sell set
          </ActionButton>
        </div>
      </form>
    </Card>
  );
}
