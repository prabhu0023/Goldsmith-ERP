import { type Audience, BROADCAST_MESSAGES, SHOWCASE_NO_PRICE_LINE } from '@goldsmith/shared';
import { Check, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAction } from '../../query/use-action';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { LINKS_PER_CALL, linksById, photoLinksQuery } from '../stock/stock-queries';
import { ActionButton, ActionError, Button, Card, Input, Notice, PageHeader, QueryBoundary, ReadError, SectionLabel, cn } from '../ui';
import { ValueSlot } from '../ui/ValueSlot';
import { AudienceChips } from './AudienceChips';
import {
  EMPTY_VALUE_LINE,
  LINK_COPIED,
  LINK_COPY_FAILED,
  LINK_REVOKED,
  type OptedInCustomer,
  SHOWCASE_MAX_PIECES,
  type ShowcaseDraft,
  type ShowcasePiece,
  cardFacts,
  catalogueInput,
  createShowcaseAction,
  createShowcaseLinkAction,
  customerInput,
  droppedTags,
  linkExpiryLine,
  linkHelp,
  linkIsLive,
  pickHeading,
  pureGoldLine,
  removedLine,
  revokeShowcaseLinkAction,
  sendShowcaseAction,
  sentLine,
  showcaseLine,
  showcaseQuery,
  startPieceOf,
  updateShowcaseAction,
} from './catalogue-queries';
import type { ShareablePiece } from './broadcast-queries';

type Mode = 'one' | 'audience';
const PICK_CUSTOMER = 'Pick who to send it to.';

/**
 * Share a set of pieces (EP-34-S12, S13). Pick from the pieces in stock, see the total pure gold
 * and "no price shown", see a piece as the customer will, and send the showcase to one opted-in
 * customer or to a broadcast audience. Everything is read from the server: the pieces, the total,
 * the customers and the refusals. This screen holds the showcase's code and what was typed. The
 * route params { pieceId, mode: 'one' } (the piece drawer's "Share") start a one-piece showcase
 * with "To one person" selected.
 */
export function CatalogueShare() {
  const { route } = useNavigation();
  return <CatalogueScreen startPieceId={startPieceOf(route.params)} />;
}

/** The screen for a showcase already started (a test or a return to one) or a new one. */
export function CatalogueScreen({ startPieceId = null, initialShowcaseId = null }: { startPieceId?: string | null; initialShowcaseId?: string | null }) {
  const [showcaseId, setShowcaseId] = useState<string | null>(initialShowcaseId);
  const [term, setTerm] = useState('');
  const [mode, setMode] = useState<Mode>(startPieceId ? 'one' : 'audience');
  const [audience, setAudience] = useState<Audience | null>(null);
  const [customer, setCustomer] = useState<OptedInCustomer | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [dropped, setDropped] = useState<string[]>([]);
  const removedByMe = useRef<Set<string>>(new Set());
  const started = useRef(false);
  const showcase = useQuery(showcaseQuery(showcaseId));
  const create = useAction(createShowcaseAction);
  const update = useAction(updateShowcaseAction);
  const send = useAction(sendShowcaseAction);
  const d = showcase.data;
  const chosen = d?.pieces ?? [];
  const chosenIds = chosen.map((p) => p.id);

  // "Share" on a piece: a one-piece showcase, once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `create.run` is a new function each render; the ref guard makes this run once
  useEffect(() => {
    if (!startPieceId || started.current) return;
    started.current = true;
    void create.run({ pieceIds: [startPieceId] }).then((answer) => {
      if (answer.ok) setShowcaseId(answer.data.id);
    });
  }, [startPieceId]);

  // A refetch that drops a piece the person did not remove means it was sold or scrapped meanwhile (EP-34-S8).
  const [seen, setSeen] = useState<{ showcaseId: string; tags: string[] } | null>(null);
  if (showcaseId !== null && d && (seen === null || seen.showcaseId !== showcaseId || seen.tags.join() !== chosenIds.join())) {
    if (seen && seen.showcaseId === showcaseId) {
      const gone = droppedTags(seen.tags, chosenIds).filter((t) => !removedByMe.current.has(t));
      if (gone.length > 0) setDropped([...dropped, ...gone.filter((t) => !dropped.includes(t))]);
    }
    setSeen({ showcaseId, tags: chosenIds });
  }

  const editable = d === undefined || d.status === 'draft';
  const busy = create.busy || update.busy;
  const toggle = async (tag: string) => {
    if (!editable || busy) return;
    const has = chosenIds.includes(tag);
    if (!has && chosenIds.length >= SHOWCASE_MAX_PIECES) return;
    if (has) removedByMe.current.add(tag);
    const next = has ? chosenIds.filter((t) => t !== tag) : [...chosenIds, tag];
    if (showcaseId === null) {
      const answer = await create.run({ pieceIds: next });
      if (answer.ok) setShowcaseId(answer.data.id);
      return;
    }
    if (d) await update.run({ showcaseId, version: d.version, pieceIds: next });
  };
  const reset = () => {
    setShowcaseId(null);
    setCustomer(null);
    setAudience(null);
    setSent(null);
    setDropped([]);
    removedByMe.current = new Set();
    setSeen(null);
  };
  const reason =
    showcaseId === null || chosen.length === 0
      ? BROADCAST_MESSAGES.showcaseNoPieces
      : mode === 'one'
        ? customer === null
          ? PICK_CUSTOMER
          : undefined
        : audience === null
          ? BROADCAST_MESSAGES.pickAudience
          : undefined;
  const doSend = async () => {
    if (showcaseId === null || !d) return;
    if (mode === 'one' && customer === null) return;
    if (mode === 'audience' && audience === null) return;
    const to = mode === 'one' && customer ? { kind: 'one' as const, customerId: customer.id } : { kind: 'audience' as const, audience: audience as Audience };
    const answer = await send.run({ showcaseId, version: d.version, to });
    if (answer.ok) setSent(sentLine(chosen.length, mode === 'one' && customer ? customer.name : audience === 'All' ? 'everyone opted in' : `the opted-in ${audience} customers`));
  };

  return (
    <div>
      <PageHeader title="Share a set of pieces" subtitle="Pick from in-stock pieces, make a little showcase, and send it. Photos and weights go, never a price." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section>
          <SectionLabel className="mb-3">{pickHeading(chosen.length)}</SectionLabel>
          <div className="relative mb-4">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
            <Input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Filter by style, collection, weight, tag"
              aria-label="Filter pieces"
              className="pl-9"
            />
          </div>
          <p className="-mt-2 mb-4 text-[13px] text-ink-3">For a weight, type grams like 20 to 50.</p>
          {dropped.map((tag) => (
            <div key={tag} className="mb-3">
              <Notice tone="wait">{removedLine(tag)}</Notice>
            </div>
          ))}
          {(create.refusal || update.refusal) && (
            <div className="mb-3">
              <Notice tone="stop">{(create.refusal ?? update.refusal)?.message}</Notice>
            </div>
          )}
          <ActionError
            refusal={null}
            maybeNotSaved={create.maybeNotSaved || update.maybeNotSaved}
            onRetry={() => void (create.maybeNotSaved ? create.retry() : update.retry())}
            busy={busy}
          />
          <PieceGrid term={term} chosenIds={chosenIds} disabled={!editable || busy} onToggle={(tag) => void toggle(tag)} />
        </section>
        <aside className="space-y-6">
          <Card>
            <SectionLabel className="mb-2">How to send it</SectionLabel>
            <h2 className="text-[15px] font-semibold text-ink">{showcaseLine(chosen.length)}</h2>
            <p className="mb-4 text-sm text-ink-3">{pureGoldLine(d?.totalPureGoldG ?? '0.0000', d?.noPriceLine ?? SHOWCASE_NO_PRICE_LINE)}</p>
            {d?.status === 'sent' ? (
              <div className="space-y-3">
                {sent && <Notice tone="live">{sent}</Notice>}
                <Button onClick={reset}>Start another showcase</Button>
              </div>
            ) : (
              <>
                <div role="radiogroup" aria-label="Who gets it" className="mb-4 flex flex-wrap gap-2">
                  <ModeChip checked={mode === 'one'} onPick={() => setMode('one')}>
                    To one person
                  </ModeChip>
                  <ModeChip checked={mode === 'audience'} onPick={() => setMode('audience')}>
                    Send to a broadcast audience
                  </ModeChip>
                </div>
                {mode === 'one' ? <CustomerPicker picked={customer} onPick={setCustomer} /> : <AudienceChips audience={audience} onPick={setAudience} />}
                <div className="mt-4 flex flex-wrap gap-2">
                  <ActionButton variant="primary" busy={send.busy} disabledReason={reason} onClick={() => void doSend()}>
                    Send showcase
                  </ActionButton>
                </div>
                {send.refusal && (
                  <div className="mt-3">
                    <Notice tone="stop">{send.refusal.message}</Notice>
                  </div>
                )}
                <ActionError refusal={null} maybeNotSaved={send.maybeNotSaved} onRetry={() => void send.retry()} busy={send.busy} />
                <p className="mt-3 text-[13px] text-ink-3">Replies land in the lead inbox as new leads.</p>
              </>
            )}
            {showcaseId !== null && d && <ShowcaseLinkPanel showcaseId={showcaseId} draft={d} />}
          </Card>
          <div>
            <SectionLabel className="mb-3">What a piece looks like to them</SectionLabel>
            <PieceCard piece={chosen[0]} />
            <p className="mt-3 text-[13px] text-ink-3">
              Only in-stock pieces can be shared, so nothing sold or scrapped ever goes out.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

/**
 * "Copy a link" and "Revoke link" (EP-34-S14a). Copy a link asks the server for the public address
 * (it holds the showcase's version, so a draft edited elsewhere is refused), copies it with
 * navigator.clipboard and says "Link copied" with the end of the link in shop time. The address is
 * held in this screen only while it could not be copied. Revoke link shows after a link was made
 * here or when the showcase read says an open link exists. Every refusal is the server's sentence.
 */
export function ShowcaseLinkPanel({ showcaseId, draft }: { showcaseId: string; draft: ShowcaseDraft }) {
  const { serverNow } = useSession();
  const make = useAction(createShowcaseLinkAction);
  const revoke = useAction(revokeShowcaseLinkAction);
  const [made, setMade] = useState<{ url: string; expiresAt: string; copied: boolean } | null>(null);
  const [revoked, setRevoked] = useState(false);
  const live = made !== null || (!revoked && linkIsLive(draft, serverNow()));
  const expiresAt = made?.expiresAt ?? draft.linkExpiresAt;
  const copy = async () => {
    const answer = await make.run({ showcaseId, version: draft.version });
    if (!answer.ok) return;
    let copied = true;
    try {
      await navigator.clipboard.writeText(answer.data.url);
    } catch {
      copied = false;
    }
    setRevoked(false);
    setMade({ url: answer.data.url, expiresAt: answer.data.expiresAt, copied });
  };
  const revokeIt = async () => {
    const answer = await revoke.run({ showcaseId });
    if (!answer.ok) return;
    setMade(null);
    setRevoked(true);
  };
  return (
    <div className="mt-4 border-t border-line pt-4">
      <SectionLabel className="mb-2">Public link</SectionLabel>
      <p className="mb-3 text-[13px] text-ink-3">{linkHelp}</p>
      <div className="flex flex-wrap gap-2">
        <ActionButton busy={make.busy} disabledReason={draft.pieces.length === 0 ? BROADCAST_MESSAGES.showcaseNoPieces : undefined} onClick={() => void copy()}>
          Copy a link
        </ActionButton>
        {live && (
          <ActionButton busy={revoke.busy} onClick={() => void revokeIt()}>
            Revoke link
          </ActionButton>
        )}
      </div>
      {made?.copied && (
        <div className="mt-3">
          <Notice tone="live">{LINK_COPIED}</Notice>
        </div>
      )}
      {made && !made.copied && (
        <div className="mt-3 space-y-2">
          <Notice tone="wait">{LINK_COPY_FAILED}</Notice>
          <Input value={made.url} readOnly aria-label="Public link" onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}
      {live && expiresAt && <p className="mt-2 text-[13px] text-ink-3">{linkExpiryLine(expiresAt)}</p>}
      {revoked && !live && (
        <div className="mt-3">
          <Notice tone="wait">{LINK_REVOKED}</Notice>
        </div>
      )}
      {(make.refusal || revoke.refusal) && (
        <div className="mt-3">
          <Notice tone="stop">{(make.refusal ?? revoke.refusal)?.message}</Notice>
        </div>
      )}
      <ActionError refusal={null} maybeNotSaved={make.maybeNotSaved || revoke.maybeNotSaved} onRetry={() => void (make.maybeNotSaved ? make.retry() : revoke.retry())} busy={make.busy || revoke.busy} />
    </div>
  );
}
function ModeChip({ checked, onPick, children }: { checked: boolean; onPick: () => void; children: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onPick}
      className={cn(
        'min-h-11 rounded-full border px-4 text-sm font-semibold',
        checked ? 'border-gold bg-gold-soft text-gold-ink' : 'border-line-2 bg-surface text-ink-2 hover:bg-paper',
      )}
    >
      {children}
    </button>
  );
}

/** The pieces in stock the server lists for the filter, with photos, to pick from. */
export function PieceGrid({ term, chosenIds, disabled, onToggle }: { term: string; chosenIds: readonly string[]; disabled: boolean; onToggle: (tag: string) => void }) {
  const list = usePagedQuery({ op: 'listShareablePieces', input: catalogueInput(term) });
  const groups: ShareablePiece[][] = [];
  for (let i = 0; i < list.items.length; i += LINKS_PER_CALL) groups.push(list.items.slice(i, i + LINKS_PER_CALL));
  return (
    <QueryBoundary label="pieces in stock" query={pagedBoundaryQuery(list)}>
      {list.items.length === 0 ? (
        <Card>
          <p className="text-[15px] text-ink-2">No piece in stock matches that.</p>
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((group) => (
            <PieceGroup key={group[0].id} items={group} chosenIds={chosenIds} disabled={disabled} onToggle={onToggle} />
          ))}
        </ul>
      )}
      {list.loadMoreError && <ReadError label="pieces in stock" message={list.loadMoreError.message} code={list.loadMoreError.code} onRetry={list.loadMore} />}
      {list.loadingMore && <p className="mt-3 text-sm text-ink-3">Loading the pieces…</p>}
      {list.hasMore && !list.loadingMore && !list.loadMoreError && (
        <div className="mt-3">
          <Button onClick={list.loadMore}>Load more</Button>
        </div>
      )}
    </QueryBoundary>
  );
}

function PieceGroup({ items, chosenIds, disabled, onToggle }: { items: ShareablePiece[]; chosenIds: readonly string[]; disabled: boolean; onToggle: (tag: string) => void }) {
  const photos = useQuery(photoLinksQuery(items.flatMap((p) => (p.photoFileId ? [p.photoFileId] : [])), 'thumbnail'));
  const urls = linksById(photos.data);
  return (
    <>
      {items.map((p) => {
        const on = chosenIds.includes(p.id);
        const url = p.photoFileId ? urls.get(p.photoFileId) : undefined;
        return (
          <li key={p.id}>
            <button
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => onToggle(p.id)}
              className={cn(
                'relative flex h-full w-full flex-col overflow-hidden rounded-xl border bg-surface text-left transition hover:border-gold disabled:opacity-70',
                on ? 'border-gold ring-2 ring-gold' : 'border-line',
              )}
            >
              {url ? <img src={url} alt="" className="h-32 w-full object-cover" /> : <div className="h-32 w-full bg-closed-soft" aria-hidden />}
              {on && (
                <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-[13px] font-semibold text-ink">
                  <Check size={14} aria-hidden /> Chosen
                </span>
              )}
              <span className="block p-3">
                <span className="block truncate text-[15px] font-semibold text-ink">{p.name}</span>
                <span className="block text-sm text-ink-3">
                  <span className="font-mono">{p.id}</span>
                  {p.purity ? ` · ${p.purity}` : ''}
                </span>
                <span className="mt-1 block font-mono text-sm font-medium tabular text-ink">{p.pureGoldG} g</span>
              </span>
            </button>
          </li>
        );
      })}
    </>
  );
}

/** One piece as the customer sees it: photo, name, facts, pure gold and the empty value socket. */
export function PieceCard({ piece }: { piece: ShowcasePiece | undefined }) {
  const photos = useQuery(photoLinksQuery(piece?.photoFileId ? [piece.photoFileId] : [], 'display'));
  if (!piece) {
    return (
      <Card>
        <p className="text-sm text-ink-3">Choose a piece to see its card.</p>
      </Card>
    );
  }
  const url = piece.photoFileId ? linksById(photos.data).get(piece.photoFileId) : undefined;
  return (
    <Card padded={false} className="overflow-hidden">
      {url && <img src={url} alt="" className="h-40 w-full object-cover" />}
      <div className="space-y-1 p-4">
        <p className="text-[15px] font-semibold text-ink">{piece.name}</p>
        <p className="text-sm text-ink-3">{cardFacts(piece)}</p>
        <p className="pt-1 text-sm text-ink-3">Pure gold</p>
        <p className="font-mono text-xl font-semibold tabular text-ink">{piece.pureGoldG} g</p>
        <p className="text-sm text-ink-4">{EMPTY_VALUE_LINE}</p>
        <ValueSlot value={null} label="Value at today's rate" />
      </div>
    </Card>
  );
}

/** "To one person": the opted-in customers the server lists, searched by name. No phone is shown. */
export function CustomerPicker({ picked, onPick }: { picked: OptedInCustomer | null; onPick: (c: OptedInCustomer) => void }) {
  const [term, setTerm] = useState('');
  const list = usePagedQuery({ op: 'listOptedInCustomers', input: customerInput(term) });
  return (
    <div>
      <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search opted-in customers by name" aria-label="Search customers" className="mb-2" />
      <QueryBoundary label="opted-in customers" query={pagedBoundaryQuery(list)}>
        <div role="radiogroup" aria-label="Customer" className="max-h-56 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {list.items.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={picked?.id === c.id}
              onClick={() => onPick(c)}
              className={cn('flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm', picked?.id === c.id ? 'bg-gold-soft text-gold-ink' : 'bg-surface hover:bg-paper')}
            >
              <span className="font-semibold">{c.name}</span>
              <span className="text-[13px] text-ink-3">{c.group}</span>
            </button>
          ))}
          {list.items.length === 0 && <p className="p-3 text-sm text-ink-3">No opted-in customer matches that.</p>}
        </div>
        {list.loadMoreError && <ReadError label="customers" message={list.loadMoreError.message} code={list.loadMoreError.code} onRetry={list.loadMore} />}
        {list.hasMore && !list.loadingMore && !list.loadMoreError && (
          <div className="mt-2">
            <Button onClick={list.loadMore}>Load more</Button>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}
