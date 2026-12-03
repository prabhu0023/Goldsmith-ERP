import { Gift, PackagePlus, ReceiptText, Search, UserPlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { useContext, useEffect, useState } from 'react';
import { plural, shopGreeting, shopLongDate } from '@goldsmith/shared';
import { LiveContext } from '../../live/use-live';
import type { RouteId } from '../../nav';
import { useOptionalQuery } from '../../query/QueryProvider';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { followParcelChannel, useRefetchWhenBack } from '../parcels/use-parcel-live';
import { groupGrams } from '../stock/stock-queries';
import { ActionButton, AttentionCard, Button, Card, Input, QueryBoundary, SectionLabel } from '../ui';
import { MISS_LINE, START_TILES, cardsQuery, figuresQuery, parcelsToFollow, searchOutcome, searchStep, wishesDueQuery } from './today-queries';
import type { TodayCard } from './today-queries';
const TILE_ICONS: Partial<Record<RouteId, ReactNode>> = {
  'stock-out': <ReceiptText size={22} />,
  'parcel-arrival': <PackagePlus size={22} />,
  'customer-new': <UserPlus size={22} />,
};
const firstName = (name: string): string => name.split(/\s+/)[0] ?? name;
function Tile({ icon, title, hint, onClick }: { icon: ReactNode; title: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-24 items-start gap-3 rounded-xl border border-line bg-surface p-4 text-left transition hover:border-gold hover:bg-gold-soft"
    >
      <span className="mt-0.5 text-gold-ink">{icon}</span>
      <span>
        <span className="block text-[15px] font-semibold text-ink">{title}</span>
        <span className="block text-sm text-ink-3">{hint}</span>
      </span>
    </button>
  );
}
function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Card className="min-w-0">
      <SectionLabel>{label}</SectionLabel>
      <div className="mt-2 text-2xl font-semibold text-ink">{children}</div>
    </Card>
  );
}
/**
 * Screen 02 (EP-31). The day as a list: what needs you now, what to start, how the showcase stands.
 * Every figure and card is read from the server and refetched on the live events the event map
 * names (EP-31-S11). The cards arrive ranked; nothing here sorts them.
 */
export function StaffToday() {
  const { go } = useNavigation();
  const { user, serverNow } = useSession();
  const api = useOptionalQuery()?.api;
  const cards = useQuery(cardsQuery);
  const figures = useQuery(figuresQuery);
  const wishes = useQuery(wishesDueQuery);
  const client = useContext(LiveContext);
  const [box, setBox] = useState('');
  const [miss, setMiss] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  useRefetchWhenBack(cards.refetch);
  useRefetchWhenBack(figures.refetch);
  useRefetchWhenBack(wishes.refetch);
  // `parcel.stopped` and `tag.saved` reach staff only on `parcel:<code>`: follow each parcel card's channel.
  const followed = parcelsToFollow(cards.data?.cards ?? []).join(',');
  useEffect(() => {
    const leaves = followed ? followed.split(',').map((code) => followParcelChannel(client, code)) : [];
    return () => {
      for (const leave of leaves) leave();
    };
  }, [client, followed]);
  const now = serverNow();
  const open = (card: TodayCard) => {
    const { action } = card;
    return action ? { label: action.label, onClick: () => go(action.route as RouteId, action.params) } : undefined;
  };
  const search = async () => {
    const step = searchStep(box);
    if (step.kind === 'browse') return go('stock');
    if (!api) return;
    setSearching(true);
    setSearchError(null);
    const answer = await api.call('findPieceByTerm', { term: step.term });
    setSearching(false);
    if (!answer.ok) return setSearchError(answer.message);
    const outcome = searchOutcome(answer.data.piece);
    if (outcome.kind === 'open') {
      setMiss(false);
      go('stock', { pieceId: outcome.pieceId });
    } else setMiss(true);
  };
  const cardList = cards.data?.cards;
  const wishList = wishes.data?.items;
  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-ink">
          {shopGreeting(now)}, {firstName(user.name)}
        </h1>
        <p className="mt-1 text-sm text-ink-3">{shopLongDate(now)}</p>
      </header>
      <form
        className="mb-6 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <div className="relative min-w-[16rem] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
          <Input
            value={box}
            onChange={(e) => {
              setBox(e.target.value);
              setMiss(false);
              setSearchError(null);
            }}
            placeholder="Search tag, HUID or name"
            aria-label="Search tag, HUID or name"
            className="pl-9"
          />
        </div>
        <ActionButton type="submit" busy={searching}>
          Find it
        </ActionButton>
        {miss && <p className="w-full text-sm font-semibold text-stop">{MISS_LINE}</p>}
        {searchError && <p className="w-full text-sm font-semibold text-stop">{searchError}</p>}
      </form>
      <QueryBoundary label="gold out today" query={figures}>
        {figures.data && (
          <Card className="mb-8 flex flex-wrap items-center justify-between gap-3">
            <div>
              <SectionLabel>Gold out today</SectionLabel>
              <p className="mt-1 text-sm text-ink-3">Pure gold in the {plural(figures.data.piecesOutTodayCount, 'piece')} billed today.</p>
            </div>
            <p className="text-3xl font-semibold text-ink">
              <span className="font-mono tabular">{groupGrams(figures.data.goldOutTodayG)}</span> <span className="text-base font-normal text-ink-3">g</span>
            </p>
          </Card>
        )}
      </QueryBoundary>
      <section className="mb-8">
        <SectionLabel className="mb-3">Needs you now{cardList ? ` · ${cardList.length}` : ''}</SectionLabel>
        <QueryBoundary label="cards that need you" query={cards}>
          {cardList && cardList.length > 0 && (
            <div className="space-y-3">
              {cardList.map((c) => (
                <AttentionCard key={c.key} tone={c.tone} title={c.title} detail={c.detail} action={open(c)} />
              ))}
            </div>
          )}
          {cardList && cardList.length === 0 && cards.status !== 'failed' && (
            <Card>
              <p className="text-[15px] text-ink-2">Nothing is waiting on you. Parcels are tagged, leads are within time and nothing is stopped.</p>
            </Card>
          )}
        </QueryBoundary>
      </section>
      <section className="mb-8">
        <SectionLabel className="mb-3">Start something</SectionLabel>
        <div className="grid gap-3 sm:grid-cols-3">
          {START_TILES.map((t) => (
            <Tile key={t.route} icon={TILE_ICONS[t.route]} title={t.title} hint={t.hint} onClick={() => go(t.route)} />
          ))}
        </div>
      </section>
      <section className="mb-8">
        <SectionLabel className="mb-3">The showcase right now</SectionLabel>
        <QueryBoundary label="showcase figures" query={figures}>
          {figures.data && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Stat label="Pure gold on the floor">
                  <span className="font-mono tabular">{groupGrams(figures.data.pureGoldOnFloorG)}</span> <span className="text-sm font-normal text-ink-3">g</span>
                </Stat>
                <Stat label="Pieces you can sell today">{figures.data.sellableCount}</Stat>
                <Stat label="Held back from the floor">{figures.data.heldBackCount}</Stat>
                <Stat label="Pieces out today">{figures.data.piecesOutTodayCount}</Stat>
              </div>
              <p className="mt-2 text-[13px] text-ink-3">Pieces out today carry {groupGrams(figures.data.goldOutTodayG)} g of pure gold.</p>
            </>
          )}
        </QueryBoundary>
      </section>
      <section>
        <SectionLabel className="mb-3">Say happy birthday{wishList ? ` · ${wishList.length}` : ''}</SectionLabel>
        <QueryBoundary label="birthdays and anniversaries" query={wishes}>
          {wishList && wishList.length === 0 && (
            <Card>
              <p className="text-[15px] text-ink-2">No birthdays or anniversaries are left to wish today.</p>
            </Card>
          )}
          {wishList && wishList.length > 0 && (
            <ul className="space-y-2">
              {wishList.map((w) => (
                <li key={`${w.customerId}:${w.occasion}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-4">
                  <Gift size={20} className="shrink-0 text-gold-ink" aria-hidden />
                  <div className="min-w-[12rem] flex-1">
                    <p className="text-[15px] font-semibold text-ink">
                      {w.name} · {w.occasion} today
                    </p>
                    <p className="text-sm text-ink-3">{w.line}</p>
                  </div>
                  <Button onClick={() => go('wishes')}>Message</Button>
                </li>
              ))}
            </ul>
          )}
        </QueryBoundary>
      </section>
    </div>
  );
}
