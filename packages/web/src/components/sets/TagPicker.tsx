import { useEffect, useState } from 'react';
import { useQuery } from '../../query/use-query';
import { Layers } from 'lucide-react';
import { type PieceCard, linksById, photoLinksQuery } from '../stock/stock-queries';
import { Button, Field, Input } from '../ui';
import { availableStockQuery, SUGGESTION_COUNT } from './set-queries';

/** A value that follows `value` after the person stops typing, so a search is not sent on every key. */
export function useSettled<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** What a suggestion says about a piece that cannot be picked, or null when it can. */
export function suggestionState(piece: Pick<PieceCard, 'tagNo' | 'set'>, taken: readonly string[]): string | null {
  if (taken.includes(piece.tagNo)) return 'Added';
  if (piece.set) return `In ${piece.set.id} · ${piece.set.name}`;
  return null;
}

/**
 * The tagged pieces in stock that match what is typed, each with its photo, name, tag, purity and
 * pure gold, to pick from. A piece already added, or in another set, shows why it cannot be picked.
 */
export function StockSuggestions({
  items,
  urls,
  taken,
  more,
  onPick,
}: {
  items: readonly PieceCard[];
  urls: ReadonlyMap<string, string>;
  taken: readonly string[];
  more: boolean;
  onPick: (tagNo: string) => void;
}) {
  if (items.length === 0) return <p className="p-3 text-[15px] text-ink-2">No tagged piece in stock matches that.</p>;
  return (
    <>
      <ul aria-label="Available tagged pieces" className="divide-y divide-line">
        {items.map((p) => {
          const state = suggestionState(p, taken);
          const url = p.photoFileId ? urls.get(p.photoFileId) : undefined;
          return (
            <li key={p.tagNo}>
              <button
                type="button"
                disabled={state !== null}
                aria-label={state ? `${p.tagNo}, ${state}` : `Add ${p.tagNo}`}
                // Keep the typing field focused, so picking one does not close the list before the click lands.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick(p.tagNo)}
                className="flex w-full items-center gap-3 p-2 text-left hover:bg-paper disabled:opacity-55"
              >
                <span className="block h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-paper">
                  {url ? (
                    <img src={url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-ink-4">
                      <Layers size={20} aria-hidden />
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-ink">{p.name}</span>
                  <span className="block text-sm text-ink-3">
                    <span className="font-mono">{p.tagNo}</span> · {p.purity ?? 'purity not recorded'}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block font-mono text-sm tabular text-ink">{p.pureGoldG} g</span>
                  <span className="block text-xs text-ink-3">{state ?? 'pure gold'}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {more && <p className="border-t border-line p-2 text-sm text-ink-3">Showing {SUGGESTION_COUNT}. Keep typing to narrow the list.</p>}
    </>
  );
}

/**
 * A field to add a piece by its tag. Focusing it, or typing in it, lists the tagged pieces in stock
 * that match, to pick with one press; typing a whole tag and pressing Enter works as before.
 * `onAdd` says whether the piece was added, and the field clears when it was.
 */
export function TagPicker({
  label,
  taken,
  onAdd,
  busy = false,
}: {
  label: string;
  taken: readonly string[];
  onAdd: (tagNo: string) => Promise<boolean>;
  busy?: boolean;
}) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const term = useSettled(text);
  const stock = useQuery(availableStockQuery(term, open));
  const items = stock.data?.items ?? [];
  const photos = useQuery(photoLinksQuery(items.flatMap((p) => (p.photoFileId ? [p.photoFileId] : [])), 'thumbnail'));
  const add = async (tagNo: string) => {
    if (tagNo.trim() === '' || busy) return;
    if (await onAdd(tagNo)) setText('');
  };
  return (
    <div className="relative">
      <div className="flex flex-wrap items-end gap-3">
        <Field label={label} className="min-w-[14rem] flex-1">
          <Input
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void add(text);
              } else if (e.key === 'Escape') setOpen(false);
            }}
            placeholder="Type a tag or a name"
            className="font-mono"
          />
        </Field>
        <Button disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => void add(text)}>
          Add it
        </Button>
      </div>
      {open && (
        <div className="absolute left-0 right-0 z-20 mt-1 max-h-96 overflow-auto rounded-lg border border-line-2 bg-surface shadow-lg">
          {stock.data ? (
            <StockSuggestions items={items} urls={linksById(photos.data)} taken={taken} more={Boolean(stock.data.nextCursor)} onPick={(tagNo) => void add(tagNo)} />
          ) : (
            <p className="p-3 text-[15px] text-ink-2">Looking for tagged pieces…</p>
          )}
        </div>
      )}
    </div>
  );
}
