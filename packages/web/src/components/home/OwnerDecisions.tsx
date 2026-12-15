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
import type { ReactNode } from 'react';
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
import { ActionButton, ActionError, AttentionCard, Button, Card, QueryBoundary, SectionLabel, StatusChip } from '../ui';
import {
  ageingAlertQuery,
  goldLocationsQuery,
  karigarsWorstFirstQuery,
  type KarigarsWorstFirst,
  ownerQueueQuery,
  type OwnerQueueCard,
  wentThroughQuery,
} from './decisions-queries';

/** The card kinds that stop work or need the owner now: they are red. */
const STOP_KINDS: readonly OwnerQueueCard['kind'][] = ['parcel_mismatch', 'problem', 'approval_return', 'approval_overdue'];
/** FR-32-15: what each of the two queue blocks says when it holds no card. */
const NOTHING_STOPPED = 'Nothing is stopped. Every parcel, job and tag is moving.';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function Block({ label, count, note, children }: { label: string; count?: number; note?: string; children: ReactNode }) {
  return (
    <section className="mb-8">
      <SectionLabel className="mb-3">
        {label}
        {count !== undefined && ` · ${count}`}
        {note && <span className="ml-1 normal-case tracking-normal">· {note}</span>}
      </SectionLabel>
      {children}
    </section>
  );
}

type ClearHandle = ReturnType<typeof useClearProblem>;
const useClearProblem = () => useAction(clearProblemAction);

/** A card of the queue as the server built it: title, detail, the note as a second line, one button. */
function QueueCard({ card, clear }: { card: OwnerQueueCard; clear: ClearHandle }) {
  const { go } = useNavigation();
  const { action } = card;
  return (
    <div>
      <AttentionCard
        tone={STOP_KINDS.includes(card.kind) ? 'stop' : 'wait'}
        title={card.title}
        detail={
          <>
            <span className="block">{card.detail}</span>
            {card.note && <span className="block">{card.note}</span>}
          </>
        }
        action={{ label: action.label, onClick: () => go(action.route, action.params) }}
      />
      {card.problemId && (
        <div className="mt-2">
          <ActionButton variant="primary" busy={clear.busy} onClick={() => void clear.run({ problemId: card.problemId as string })}>
            {CLEAR_WORDS}
          </ActionButton>
        </div>
      )}
    </div>
  );
}

function QueueBlocks() {
  const queue = useQuery(ownerQueueQuery);
  const clear = useClearProblem();
  const d = queue.data;
  const blocking = d?.cards.filter((c) => c.block === 'blocking') ?? [];
  const late = d?.cards.filter((c) => c.block === 'late') ?? [];
  const list = (cards: OwnerQueueCard[]) =>
    cards.length === 0 ? (
      <Card>
        <p className="text-[15px] text-ink-2">{NOTHING_STOPPED}</p>
      </Card>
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
        <>
          <Block label="Nothing moves until you answer" count={d.blockingCount}>
            {list(blocking)}
            <div className="mt-2">
              <ActionError refusal={clear.refusal} maybeNotSaved={clear.maybeNotSaved} onRetry={() => void clear.retry()} busy={clear.busy} />
            </div>
          </Block>
          <Block label="Running late" count={d.lateCount} note="the clock told me, not a person">
            {list(late)}
          </Block>
        </>
      )}
    </QueryBoundary>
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
          <div className="space-y-3">
            <AttentionCard
              tone="live"
              title={wentThroughHeadline(d.parcels.count, serverNow())}
              detail={
                d.parcels.count === 0
                  ? 'When a parcel matches, the staff who tagged it release it. It will be counted here.'
                  : wentThroughSummary(d.parcels.count, d.parcels.pieceCount, d.parcels.pureGoldG)
              }
            />
            <AttentionCard tone="closed" title={wentThroughOutLine(d.piecesOut, d.wishesSent)} />
            <p className="text-sm text-ink-3">{WENT_THROUGH_NOTE}</p>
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
    <Card>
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
    </Card>
  );
}

function GoldTile({ label, figure, line }: { label: string; figure: ReactNode; line: string }) {
  return (
    <Card>
      <SectionLabel>{label}</SectionLabel>
      <p className="mt-2 text-right font-mono text-[26px] font-semibold text-ink tabular">{figure}</p>
      <p className="mt-1 text-right text-sm text-ink-3">{line}</p>
    </Card>
  );
}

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
  return (
    <Block label="Where the gold is right now">
      <QueryBoundary label="gold locations" query={read}>
        {d && (
          <div className={`grid gap-3 sm:grid-cols-2 ${metalPool ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
            <GoldTile label="Gold on the floor" figure={grams(d.floor.pureGoldG)} line={`${plural(d.floor.pieceCount, 'piece')}, ready to sell`} />
            <GoldTile
              label="Gold with karigars"
              figure={grams(d.withKarigars.goldG)}
              line={`${plural(d.withKarigars.openJobs, 'open job')} · ${d.withKarigars.pastDateJobs} past their date`}
            />
            {metalPool && <GoldTile label="Metal pool" figure={grams(d.pool.balanceG)} line="free to issue" />}
            <GoldTile label="Pieces out today" figure={String(d.outToday.pieceCount)} line={`${groupGrams(d.outToday.pureGoldG)} g pure gold`} />
          </div>
        )}
      </QueryBoundary>
    </Block>
  );
}

/** "Kundan and Polki", "Kundan, Polki and Temple". */
const listWords = (items: readonly string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** Basis points as a percent with two decimals, from integers: 142 -> "1.42". */
const percent = (bp: number): string => `${Math.trunc(bp / 100)}.${String(bp % 100).padStart(2, '0')}`;

/** "Lakshmi Devi and Vijay Kumar are both inside their allowance. Nothing to do there." */
function insideLine(names: readonly string[]): string {
  const who = names.length === 1 ? 'is' : names.length === 2 ? 'are both' : 'are all';
  return `${listWords(names)} ${who} inside their allowance. Nothing to do there.`;
}

function KarigarRow({ k }: { k: KarigarsWorstFirst['over'][number] }) {
  const { go } = useNavigation();
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[15px] font-semibold text-ink">
            {k.name} · <span className="font-mono">{k.id}</span>
            {k.specialties.length > 0 && ` · ${listWords(k.specialties)}`}
            {` · ${plural(k.openJobs, 'open job')}`}
          </p>
        </div>
        <Button onClick={() => go('karigars', { karigarId: k.id })}>Open ledger</Button>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-4">
        <div>
          <dt className="text-sm text-ink-3">Metal loss</dt>
          <dd className="font-mono text-xl font-medium text-stop tabular">{percent(k.metalLossBp)}%</dd>
          <dd className="text-[13px] text-ink-3">allowed {percent(k.wastageBp)}%</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-3">Delivers</dt>
          <dd className="font-mono text-xl font-medium text-wait tabular">+{days(k.daysLate)} late</dd>
        </div>
      </dl>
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
              <Card>
                <p className="text-[15px] text-ink-2">No karigar is over their allowance. Nothing to do there.</p>
              </Card>
            ) : (
              d.over.map((k) => <KarigarRow key={k.id} k={k} />)
            )}
            {d.inside.length > 0 && (
              <p className="flex flex-wrap items-center gap-2 text-sm text-ink-3">
                <StatusChip tone="live" label="Inside allowance" />
                {insideLine(d.inside.map((k) => k.name))}
              </p>
            )}
            <Button variant="quiet" size="sm" onClick={() => go('karigars')}>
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
        <Block label="Gold sitting too long">
          <AttentionCard tone="wait" title={alert.title} detail={alert.detail} />
          {wired.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {wired.map((a) => (
                <Button key={a.kind} variant={a.kind === 'push' ? 'primary' : 'secondary'} onClick={() => open(a.route, a.params)}>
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
  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-ink">{queue.data ? ownerHeadline(queue.data.total) : 'Decisions'}</h1>
        <p className="mt-1 text-sm text-ink-3">
          {shopLongDate(serverNow())} · {DECISIONS_PAGE_LINE}
        </p>
      </header>
      <QueueBlocks />
      <WentThroughBlock />
      <Block label="The rules behind these alerts">
        <RulesPanel />
      </Block>
      <GoldBlock />
      <KarigarsBlock />
      <AgeingBlock />
    </div>
  );
}
