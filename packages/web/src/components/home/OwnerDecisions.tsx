import {
  DECISIONS_PAGE_LINE,
  groupGrams,
  ownerHeadline,
  shopLongDate,
  WENT_THROUGH_NOTE,
  wentThroughHeadline,
  wentThroughOutLine,
  wentThroughSummary,
} from '@goldsmith/shared';
import { ChevronDown, CircleCheck, Clock, FileClock, FilePenLine, Gem, Hammer, MessageCircle, OctagonAlert, PackageCheck, Recycle, Scale, Send, Store, Coins, Undo2, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { isRouteId, type RouteId } from '../../nav';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useMetalPoolEnabled } from '../../shell/pricing';
import { useSession } from '../../shell/session-context';
import { days } from '../jobs/job-queries';
import { CLEAR_WORDS } from '../problems/ProblemBanner';
import { clearProblemAction } from '../problems/problem-queries';
import { isWiredRoute } from '../registry';
import { ShopRules } from '../settings/ShopRules';
import { ActionButton, ActionError, AttentionCard, BulletBar, Button, Card, cn, Disclosure, IconBadge, QueryBoundary, SectionLabel, SegmentBar, StatusChip } from '../ui';
import { DecisionCard } from './DecisionCard';
import { goldShares, initials, lossBar, percent, QUEUE_SECTION_ID } from './decision-figures';
import {
  ageingAlertQuery,
  goldLocationsQuery,
  karigarsWorstFirstQuery,
  type KarigarsWorstFirst,
  ownerQueueQuery,
  type OwnerQueueCard,
  wentThroughQuery,
} from './decisions-queries';
import { OwnerSnapshot } from './OwnerSnapshot';

/** The card kinds that stop work or need the owner now: they are red. */
const STOP_KINDS: readonly OwnerQueueCard['kind'][] = ['parcel_mismatch', 'problem', 'approval_return', 'approval_overdue'];
/** One picture per card kind. */
const KIND_ICON: Record<OwnerQueueCard['kind'], LucideIcon> = {
  parcel_mismatch: Scale,
  problem: OctagonAlert,
  edits: FilePenLine,
  scrap: Recycle,
  late_leads: MessageCircle,
  overdue_jobs: Clock,
  approval_return: Undo2,
  approval_overdue: FileClock,
};
/** FR-32-15: what each of the two queue blocks says when it holds no card. */
const NOTHING_STOPPED = 'Nothing is stopped. Every parcel, job and tag is moving.';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function Block({
  label,
  count,
  note,
  className = 'mb-8',
  id,
  collapsible = false,
  children,
}: {
  label: string;
  count?: number;
  note?: string;
  className?: string;
  id?: string;
  /** Header becomes a button that hides or shows the block; open by default. */
  collapsible?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const heading = (
    <>
      {label}
      {count !== undefined && ` · ${count}`}
      {note && <span className="ml-1 normal-case tracking-normal">· {note}</span>}
    </>
  );
  return (
    <section id={id} tabIndex={id ? -1 : undefined} className={id ? cn(className, 'scroll-mt-16 focus:outline-none') : className}>
      {collapsible ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="mb-3 flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <SectionLabel>{heading}</SectionLabel>
          <ChevronDown aria-hidden className={cn('h-4 w-4 shrink-0 transition-transform', !open && '-rotate-90')} />
        </button>
      ) : (
        <SectionLabel className="mb-3">{heading}</SectionLabel>
      )}
      <div hidden={collapsible && !open}>{children}</div>
    </section>
  );
}

type ClearHandle = ReturnType<typeof useClearProblem>;
const useClearProblem = () => useAction(clearProblemAction);

/** A card of the queue as the server built it: title, detail, one primary button; the note is behind a disclosure. */
function QueueCard({ card, clear }: { card: OwnerQueueCard; clear: ClearHandle }) {
  const { go } = useNavigation();
  const { action } = card;
  return (
    <DecisionCard
      tone={STOP_KINDS.includes(card.kind) ? 'stop' : 'wait'}
      icon={KIND_ICON[card.kind]}
      title={card.title}
      detail={card.detail}
      note={card.note}
      primary={{ label: action.label, onClick: () => go(action.route, action.params) }}
      secondary={
        card.problemId && (
          <ActionButton
            variant="secondary"
            className="min-h-[44px] w-full sm:min-h-11 sm:w-auto"
            busy={clear.busy}
            onClick={() => void clear.run({ problemId: card.problemId as string })}
          >
            {CLEAR_WORDS}
          </ActionButton>
        )
      }
    />
  );
}

function QueueBlocks({ open }: { open: boolean }) {
  const queue = useQuery(ownerQueueQuery);
  const clear = useClearProblem();
  const d = queue.data;
  const blocking = d?.cards.filter((c) => c.block === 'blocking') ?? [];
  const late = d?.cards.filter((c) => c.block === 'late') ?? [];
  const list = (cards: OwnerQueueCard[]) =>
    cards.length === 0 ? (
      <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5">
        <IconBadge icon={CircleCheck} tone="live" size="sm" />
        <p className="text-sm text-ink-2">{NOTHING_STOPPED}</p>
      </div>
    ) : (
      <div className="space-y-3">
        {cards.map((c) => (
          <QueueCard key={c.key} card={c} clear={clear} />
        ))}
      </div>
    );
  return (
    <QueryBoundary label="owner queue" query={queue}>
      {d && (
        <div hidden={!open}>
          <Block id={QUEUE_SECTION_ID} label="Nothing moves until you answer" count={d.blockingCount} collapsible className="mb-6">
            {list(blocking)}
            <div className="mt-2">
              <ActionError refusal={clear.refusal} maybeNotSaved={clear.maybeNotSaved} onRetry={() => void clear.retry()} busy={clear.busy} />
            </div>
          </Block>
          <Block label="Running late" count={d.lateCount} note="the clock told me, not a person" collapsible className="mb-6">
            {list(late)}
          </Block>
        </div>
      )}
    </QueryBoundary>
  );
}

function Counter({ icon: Icon, figure, word }: { icon: LucideIcon; figure: number; word: string }) {
  return (
    <li className="rounded-lg bg-paper px-2 py-2">
      <Icon aria-hidden className="mx-auto size-4 text-ink-3" />
      <p className="mt-1 font-mono text-lg font-semibold leading-none text-ink tabular">{figure}</p>
      <p className="mt-0.5 text-[13px] leading-tight text-ink-3">{word}</p>
    </li>
  );
}
function WentThroughBlock() {
  const { serverNow } = useSession();
  const read = useQuery(wentThroughQuery);
  const d = read.data;
  return (
    <Block label="Went through without you today" note="no buttons here">
      <QueryBoundary label="went through today" query={read}>
        {d && (
          <div className="rounded-xl border border-line border-l-4 border-l-live bg-surface p-4">
            <div className="flex items-center gap-3">
              <IconBadge icon={CircleCheck} tone="live" />
              <p className="text-[15px] font-semibold text-ink">{wentThroughHeadline(d.parcels.count, serverNow())}</p>
            </div>
            <ul className="mt-3 grid grid-cols-3 gap-2 text-center">
              <Counter icon={PackageCheck} figure={d.parcels.count} word={d.parcels.count === 1 ? 'parcel' : 'parcels'} />
              <Counter icon={Store} figure={d.piecesOut} word={d.piecesOut === 1 ? 'piece out' : 'pieces out'} />
              <Counter icon={Send} figure={d.wishesSent} word={d.wishesSent === 1 ? 'wish sent' : 'wishes sent'} />
            </ul>
            <Disclosure variant="inline" title="Details" className="mt-1">
              <div className="space-y-2">
                <p className="text-sm text-ink-3">
                  {d.parcels.count === 0
                    ? 'When a parcel matches, the staff who tagged it release it. It will be counted here.'
                    : wentThroughSummary(d.parcels.count, d.parcels.pieceCount, d.parcels.pureGoldG)}
                </p>
                <p className="text-sm text-ink-3">{wentThroughOutLine(d.piecesOut, d.wishesSent)}</p>
                <p className="text-sm text-ink-3">{WENT_THROUGH_NOTE}</p>
              </div>
            </Disclosure>
          </div>
        )}
      </QueryBoundary>
    </Block>
  );
}

/** The rules behind the alerts: the server-backed rules (EP-13) and the parcel rule, which has nothing to set. */
function RulesPanel() {
  const { go } = useNavigation();
  return (
    <div>
      <ShopRules>
        <div>
          <p className="text-sm font-semibold text-ink-2">A parcel comes to me when</p>
          <p className="mt-2 text-[15px] text-ink">the gap is bigger than the scales could cause.</p>
          <p className="mt-1 text-sm text-ink-3">
            Nothing for you to set. Every item tagged, and gross, stone and net all agree within what the scales can explain, or I see it.{' '}
            <button type="button" className="font-semibold text-gold-ink underline" onClick={() => go('scales')}>
              See the scales
            </button>
          </p>
        </div>
      </ShopRules>
    </div>
  );
}

function GoldTile({ label, figure, line, icon: Icon, dot }: { label: string; figure: ReactNode; line: string; icon: LucideIcon; dot?: string }) {
  return (
    <div className="p-4">
      <SectionLabel className="flex items-center gap-2">
        <Icon aria-hidden className="size-4 shrink-0 text-ink-3" />
        {dot && <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', dot)} />}
        {label}
      </SectionLabel>
      <p className="mt-2 font-mono text-[22px] font-semibold text-ink tabular sm:text-[26px]">{figure}</p>
      <p className="mt-1 text-sm text-ink-3">{line}</p>
    </div>
  );
}

/** Bar segment and key dot colours by place. Gold is a fill only; the meaning is in the words beside it. */
const PLACE_BG = { floor: 'bg-gold', karigars: 'bg-ink-2', pool: 'bg-ink-4' } as const;
const PLACE_WORD = { floor: 'On the floor', karigars: 'With karigars', pool: 'In the pool' } as const;
const grams = (g: string): ReactNode => (
  <>
    {groupGrams(g)}
    <span className="ml-1 text-sm font-normal text-ink-3">g</span>
  </>
);

function GoldBlock() {
  const read = useQuery(goldLocationsQuery);
  const metalPool = useMetalPoolEnabled();
  const d = read.data;
  const shares = d ? goldShares({ floorG: d.floor.pureGoldG, karigarsG: d.withKarigars.goldG, poolG: metalPool ? d.pool.balanceG : null }) : [];
  return (
    <Block label="Where the gold is right now">
      <QueryBoundary label="gold locations" query={read}>
        {d && (
          <Card padded={false} className="overflow-hidden">
            <div className="border-b border-line p-4">
              <SegmentBar
                label={shares.map((p) => `${PLACE_WORD[p.key]} ${Math.round(p.pct)}%`).join(', ')}
                segments={shares.map((p) => ({ pct: p.pct, className: PLACE_BG[p.key] }))}
              />
            </div>
            <div className={`grid grid-cols-2 gap-px bg-line ${metalPool ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} [&>div]:bg-surface [&>div:last-child:nth-child(odd)]:col-span-2 lg:[&>div:last-child:nth-child(odd)]:col-span-1`}>
            <GoldTile icon={Gem} dot={PLACE_BG.floor} label="Gold on the floor" figure={grams(d.floor.pureGoldG)} line={`${plural(d.floor.pieceCount, 'piece')}, ready to sell`} />
            <GoldTile
              icon={Hammer}
              dot={PLACE_BG.karigars}
              label="Gold with karigars"
              figure={grams(d.withKarigars.goldG)}
              line={`${plural(d.withKarigars.openJobs, 'open job')} · ${d.withKarigars.pastDateJobs} past their date`}
            />
            {metalPool && <GoldTile icon={Coins} dot={PLACE_BG.pool} label="Metal pool" figure={grams(d.pool.balanceG)} line="free to issue" />}
            <GoldTile icon={Store} label="Pieces out today" figure={String(d.outToday.pieceCount)} line={`${groupGrams(d.outToday.pureGoldG)} g pure gold`} />
            </div>
          </Card>
        )}
      </QueryBoundary>
    </Block>
  );
}

/** "Kundan and Polki", "Kundan, Polki and Temple". */
const listWords = (items: readonly string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;


/** "Lakshmi Devi and Vijay Kumar are both inside their allowance. Nothing to do there." */
function insideLine(names: readonly string[]): string {
  const who = names.length === 1 ? 'is' : names.length === 2 ? 'are both' : 'are all';
  return `${listWords(names)} ${who} inside their allowance. Nothing to do there.`;
}

/** How many karigars over their allowance show before "Show N more". */
const OVER_SHOWN = 3;
function KarigarRow({ k }: { k: KarigarsWorstFirst['over'][number] }) {
  const { go } = useNavigation();
  const bar = lossBar(k);
  return (
    <Card padded={false} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-closed-soft text-sm font-semibold text-ink-2">
          {initials(k.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-ink">
            {k.name} · <span className="font-mono">{k.id}</span>
            {k.specialties.length > 0 && ` · ${listWords(k.specialties)}`}
            {` · ${plural(k.openJobs, 'open job')}`}
          </p>
          <p className="mt-0.5 text-sm text-ink-3">
            Metal loss <span className="font-mono font-medium text-stop tabular">{percent(k.metalLossBp)}%</span> (allowed {percent(k.wastageBp)}%) ·
            Delivers <span className="font-mono font-medium text-wait tabular">+{days(k.daysLate)} late</span>
          </p>
          <BulletBar className="mt-2.5 max-w-xs" fillPct={bar.fillPct} markPct={bar.markPct} tone="stop" />
        </div>
      </div>
      <Button size="sm" className="min-h-[44px] w-full sm:min-h-9 sm:w-auto" onClick={() => go('karigars', { karigarId: k.id })}>
        Open ledger
      </Button>
    </Card>
  );
}

function KarigarsBlock() {
  const { go } = useNavigation();
  const read = useQuery(karigarsWorstFirstQuery);
  const d = read.data;
  return (
    <Block label="Karigars, worst first">
      <QueryBoundary label="karigars" query={read}>
        {d && (
          <div className="space-y-3">
            {d.over.length === 0 ? (
              <p className="rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink-2">
                No karigar is over their allowance. Nothing to do there.
              </p>
            ) : (
              <>
                {d.over.slice(0, OVER_SHOWN).map((k) => (
                  <KarigarRow key={k.id} k={k} />
                ))}
                {d.over.length > OVER_SHOWN && (
                  <Disclosure variant="inline" title={`Show ${d.over.length - OVER_SHOWN} more`}>
                    <div className="space-y-3">
                      {d.over.slice(OVER_SHOWN).map((k) => (
                        <KarigarRow key={k.id} k={k} />
                      ))}
                    </div>
                  </Disclosure>
                )}
              </>
            )}
            {d.inside.length > 0 && (
              <p className="flex flex-wrap items-center gap-2 text-sm text-ink-3">
                <StatusChip tone="live" label="Inside allowance" />
                {insideLine(d.inside.map((k) => k.name))}
              </p>
            )}
            <Button variant="quiet" size="sm" className="max-sm:min-h-[44px]" onClick={() => go('karigars')}>
              All {d.total} karigars
            </Button>
          </div>
        )}
      </QueryBoundary>
    </Block>
  );
}

/** The gold sitting too long (EP-32-S11). A button shows only once its route is wired (S11 AC3). */
function AgeingBlock() {
  const { go } = useNavigation();
  const read = useQuery(ageingAlertQuery);
  const alert = read.data?.alert ?? null;
  const open = (route: string, params: Record<string, string>) => {
    if (isRouteId(route)) go(route as RouteId, params);
  };
  const wired = alert?.actions.filter((a) => isRouteId(a.route) && isWiredRoute(a.route as RouteId)) ?? [];
  return (
    <QueryBoundary label="ageing alert" query={read}>
      {alert && (
        <Block label="Gold sitting too long" className="mb-6">
          <AttentionCard tone="wait" title={alert.title} detail={alert.detail} />
          {wired.length > 0 && (
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              {wired.map((a) => (
                <Button
                  key={a.kind}
                  variant={a.kind === 'push' ? 'primary' : 'secondary'}
                  className="min-h-[44px] w-full sm:min-h-11 sm:w-auto"
                  onClick={() => open(a.route, a.params)}
                >
                  {a.label}
                </Button>
              ))}
            </div>
          )}
        </Block>
      )}
    </QueryBoundary>
  );
}

/** Screens 08 and 13. Only what nobody else may do; a parcel that matches never appears as a card. */
export function OwnerDecisions() {
  const { serverNow } = useSession();
  const queue = useQuery(ownerQueueQuery);
  const [queueOpen, setQueueOpen] = useState(true);
  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-ink">{queue.data ? ownerHeadline(queue.data.total) : 'Decisions'}</h1>
        <p className="mt-1 text-sm text-ink-3">
          {shopLongDate(serverNow())} · {DECISIONS_PAGE_LINE}
        </p>
      </header>
      <OwnerSnapshot queueOpen={queueOpen} onToggleQueue={() => setQueueOpen((o) => !o)} />
      <QueueBlocks open={queueOpen} />
      <AgeingBlock />
      <GoldBlock />
      <WentThroughBlock />
      <KarigarsBlock />
      <Disclosure title="The rules behind these alerts" hint="Lead timer, who is told, how">
        <RulesPanel />
      </Disclosure>
    </div>
  );
}
