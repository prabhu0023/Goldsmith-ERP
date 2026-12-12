import { Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQuery } from '../../query/use-query';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { defineQuery } from '../../query/query-client';
import { useNavigation } from '../../shell/navigation';
import { useMetalPoolEnabled } from '../../shell/pricing';
import { useSession } from '../../shell/session-context';
import { Button, Card, Input, PageHeader, QueryBoundary, ReadError, StatusChip, cn } from '../ui';
import { MetalPool } from './MetalPool';
import { PieceDrawer } from './PieceDrawer';
import { PrintTagButton } from './print/PrintTagButton';
import {
  askedLine,
  linksById,
  orderAnotherLabel,
  photoLinksQuery,
  SOLD_OUT_PAGE_SIZE,
  stateWord,
  stockListInput,
  stockTotalsQuery,
  tagLine,
  totalsLine,
  LINKS_PER_CALL,
  type PieceCard,
  type SoldOutCard,
  type StockChip,
  type StockCounts,
} from './stock-queries';
import type { StockFilter } from '@goldsmith/shared';
/** Requests go out only after the typing stops this long (EP-22-S4 AC4). */
export const SEARCH_DEBOUNCE_MS = 300;
const CHIPS: { id: StockChip; label: string; count: (c: StockCounts) => number }[] = [
  { id: 'can_sell', label: 'Can sell', count: (c) => c.canSell },
  { id: 'with_qc', label: 'With QC', count: (c) => c.withQc },
  { id: 'sold_out', label: 'Sold out', count: (c) => c.soldOut },
  { id: 'billed', label: 'Billed', count: (c) => c.billed },
];
/** Where "Order another" goes: the wired order copy for the design, no weight filled in (EP-19-S13). */
export const reorderRoute = (designId: string): ['order-copy', { designId: string }] => ['order-copy', { designId }];
/** The ticked cards of the stock list: the set of tag numbers, in the order they were ticked, and the toggle for one card. */
export interface PieceSelection {
  picked: ReadonlySet<string>;
  onToggle: (tagNo: string) => void;
}
/** "1 selected", "3 selected". */
export const selectedLine = (n: number): string => `${n} selected`;
/** `value`, once it has stayed the same for `ms`. */
function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}
/**
 * Showroom stock (EP-22-S3 to S10), read from the server: the header totals, the four chips with
 * the shop's counts, the newest pieces first page by page, search, the sold-out designs and the
 * piece drawer. Live events refetch these reads through the event map (EP-22-S7).
 */
export function ShowroomStock() {
  const { route, go } = useNavigation();
  const { role } = useSession();
  // The last piece chip stays read while Sold out is shown, so the counts stay live there too.
  const [pieceChip, setPieceChip] = useState<StockFilter>('can_sell');
  const [chip, setChip] = useState<StockChip>('can_sell');
  const [text, setText] = useState('');
  const term = useDebounced(text.trim(), SEARCH_DEBOUNCE_MS);
  const [selected, setSelected] = useState<string | null>(route.params?.pieceId ?? null);
  const [showPool, setShowPool] = useState(false);
  // Tag numbers ticked for printing; a Set keeps the order they were ticked in. Nothing else clears it.
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const toggle = (tagNo: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (!next.delete(tagNo)) next.add(tagNo);
      return next;
    });
  const metalPool = useMetalPoolEnabled();
  const input = stockListInput(pieceChip, term);
  // The first page's answer, for the counts (the same cache entry as the list's first page).
  const first = useQuery(defineQuery({ op: 'listPieces', input }));
  const counts = first.data?.counts;
  const totals = useQuery(stockTotalsQuery);
  const choose = (id: StockChip) => {
    setChip(id);
    if (id !== 'sold_out') setPieceChip(id);
  };
  return (
    <div>
      <PageHeader
        title="Showroom stock"
        subtitle={totals.data ? totalsLine(totals.data.inStockCount, totals.data.pureGoldG) : undefined}
        actions={
          <>
            {role === 'owner' && metalPool && (
              <Button onClick={() => setShowPool(!showPool)} aria-expanded={showPool}>
                {showPool ? 'Hide the metal pool' : 'Metal pool'}
              </Button>
            )}
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => go('parcels')}>
              Register new arrival
            </Button>
          </>
        }
      />
      {totals.status === 'failed' && totals.error && (
        <div className="mb-4">
          <ReadError label="stock totals" message={totals.error.message} code={totals.error.code} onRetry={() => void totals.refetch()} />
        </div>
      )}
      {showPool && role === 'owner' && metalPool && (
        <div className="mb-5">
          <MetalPool />
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {chip !== 'sold_out' && (
          <div className="relative min-w-[16rem] flex-1">
            <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
            <Input
              aria-label="Search tag, HUID, name or collection"
              placeholder="Search tag, HUID, name or collection"
              className="pl-10"
              maxLength={60}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
        )}
        <div role="tablist" aria-label="Stock lists" className="flex flex-wrap gap-2">
          {CHIPS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={chip === c.id}
              onClick={() => choose(c.id)}
              className={cn(
                'min-h-11 rounded-full border px-4 text-sm font-semibold',
                chip === c.id ? 'border-gold bg-gold-soft text-gold-ink' : 'border-line-2 bg-surface text-ink-2 hover:bg-paper',
              )}
            >
              {c.label}
              {counts && <> · {c.count(counts)}</>}
            </button>
          ))}
        </div>
        <span className="text-sm text-ink-3">Newest first</span>
      </div>
      {chip !== 'sold_out' && picked.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold text-ink-2">{selectedLine(picked.size)}</span>
          <PrintTagButton tagNos={[...picked]} label="Print Selected Tags" />
          <Button variant="quiet" onClick={() => setPicked(new Set())}>
            Clear selection
          </Button>
        </div>
      )}
      {chip === 'sold_out' ? (
        <SoldOutList onOrder={(designId) => go(...reorderRoute(designId))} />
      ) : (
        <PieceList input={input} term={term} onOpen={setSelected} selection={role === 'karigar' ? undefined : { picked, onToggle: toggle }} />
      )}
      {selected && <PieceDrawer tagNo={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
/** One chip's pieces, newest first, page by page. A changed chip or term is a new input, so a new chain of pages. */
export function PieceList({
  input,
  term,
  onOpen,
  selection,
}: {
  input: ReturnType<typeof stockListInput>;
  term: string;
  onOpen: (tagNo: string) => void;
  selection?: PieceSelection;
}) {
  const list = usePagedQuery({ op: 'listPieces', input });
  return (
    <>
      <QueryBoundary label="showroom stock" query={pagedBoundaryQuery(list)}>
        {list.items.length === 0 ? (
          <Card>
            <p className="text-[15px] text-ink-2">{term ? `No piece matches "${term}".` : 'Nothing in this list.'}</p>
          </Card>
        ) : (
          <PieceCards items={list.items} onOpen={onOpen} selection={selection} />
        )}
      </QueryBoundary>
      {list.loadMoreError && (
        <div className="mt-3">
          <ReadError label="showroom stock" message={list.loadMoreError.message} code={list.loadMoreError.code} onRetry={list.loadMore} />
        </div>
      )}
      {list.loadingMore && <p className="mt-3 text-sm text-ink-3">Loading the showroom stock…</p>}
      {list.hasMore && !list.loadingMore && !list.loadMoreError && (
        <div className="mt-5 text-center">
          <Button onClick={list.loadMore}>Show more</Button>
        </div>
      )}
    </>
  );
}
/** The cards in groups of at most 50, so each group's photos come in one readFileLinks call. */
function PieceCards({ items, onOpen, selection }: { items: PieceCard[]; onOpen: (tagNo: string) => void; selection?: PieceSelection }) {
  const groups: PieceCard[][] = [];
  for (let i = 0; i < items.length; i += LINKS_PER_CALL) groups.push(items.slice(i, i + LINKS_PER_CALL));
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {groups.map((group) => (
        <CardGroup key={group[0].tagNo} items={group} onOpen={onOpen} selection={selection} />
      ))}
    </ul>
  );
}
function CardGroup({ items, onOpen, selection }: { items: PieceCard[]; onOpen: (tagNo: string) => void; selection?: PieceSelection }) {
  const photos = useQuery(photoLinksQuery(items.flatMap((p) => (p.photoFileId ? [p.photoFileId] : [])), 'thumbnail'));
  const urls = linksById(photos.data);
  return (
    <>
      {items.map((p) => (
        <li key={p.tagNo} className="relative">
          <StockCard piece={p} photoUrl={p.photoFileId ? urls.get(p.photoFileId) : undefined} onOpen={() => onOpen(p.tagNo)} />
          {selection && (
            <label className="absolute right-1 top-1 flex h-11 w-11 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                className="h-5 w-5 cursor-pointer"
                aria-label={`Select ${p.tagNo} for printing`}
                checked={selection.picked.has(p.tagNo)}
                onChange={() => selection.onToggle(p.tagNo)}
              />
            </label>
          )}
        </li>
      ))}
    </>
  );
}
function StockCard({ piece: p, photoUrl, onOpen }: { piece: PieceCard; photoUrl: string | undefined; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-line bg-surface text-left transition hover:border-gold hover:shadow-md"
    >
      <div className="flex gap-4 p-4">
        {photoUrl ? (
          <img src={photoUrl} alt="" className="h-24 w-24 shrink-0 rounded-lg object-cover" />
        ) : (
          <div className="h-24 w-24 shrink-0 rounded-lg bg-closed-soft" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <StatusChip kind="piece" value={p.status} label={stateWord(p.status)} />
          <h2 className="mt-1.5 truncate text-[15px] font-semibold text-ink">{p.name}</h2>
          <p className="truncate font-mono text-sm text-ink-3">{tagLine(p.tagNo, p.purity, p.style)}</p>
        </div>
      </div>
      <div className="mt-auto space-y-1 border-t border-line px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-ink-3">Pure gold</span>
          <span className="font-mono text-xl font-semibold tabular text-ink">{p.pureGoldG} g</span>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-ink-3">Gross · stones</span>
          <span className="font-mono text-sm tabular text-ink-2">
            {p.grossG} g · {p.stoneG} g
          </span>
        </div>
      </div>
    </button>
  );
}
/** The Sold out chip (EP-22-S9): designs with none in stock, each with its reorder button. */
export function SoldOutList({ onOrder }: { onOrder: (designId: string) => void }) {
  const list = usePagedQuery({ op: 'listSoldOutDesigns', input: { pageSize: SOLD_OUT_PAGE_SIZE } });
  return (
    <>
      <QueryBoundary label="sold-out designs" query={pagedBoundaryQuery(list)}>
        {list.items.length === 0 ? (
          <Card>
            <p className="text-[15px] text-ink-2">No design is sold out.</p>
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {list.items.map((d) => (
              <li key={d.designId}>
                <SoldOutDesignCard design={d} onOrder={() => onOrder(d.designId)} />
              </li>
            ))}
          </ul>
        )}
      </QueryBoundary>
      {list.loadMoreError && (
        <div className="mt-3">
          <ReadError label="sold-out designs" message={list.loadMoreError.message} code={list.loadMoreError.code} onRetry={list.loadMore} />
        </div>
      )}
      {list.hasMore && !list.loadingMore && !list.loadMoreError && (
        <div className="mt-5 text-center">
          <Button onClick={list.loadMore}>Show more</Button>
        </div>
      )}
    </>
  );
}
function SoldOutDesignCard({ design: d, onOrder }: { design: SoldOutCard; onOrder: () => void }) {
  const asked = askedLine(d.askedCount, d.firstAskedAt);
  return (
    <Card className="flex h-full flex-col gap-2">
      <StatusChip tone="closed" label="Sold out" className="self-start" />
      <h2 className="truncate text-[15px] font-semibold text-ink">{d.name}</h2>
      <p className="truncate font-mono text-sm text-ink-3">{tagLine(d.lastTagNo, d.purity, d.style)}</p>
      {asked && <p className="text-sm text-ink-2">{asked}</p>}
      <div className="mt-auto pt-2">
        <Button onClick={onOrder}>{orderAnotherLabel(d.reorderFrom)}</Button>
      </div>
    </Card>
  );
}
