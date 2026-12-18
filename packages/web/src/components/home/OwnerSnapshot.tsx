import { groupGrams } from '@goldsmith/shared';
import { ChevronRight, CircleCheck, CircleX, Clock, Gem, Hammer, MessageCircle, OctagonAlert, ReceiptText, Siren, Store, UserX, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { RouteId } from '../../nav';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { useNavigation } from '../../shell/navigation';
import { cn, Donut, IconBadge, SegmentBar, type VisualTone, WeekStrip } from '../ui';
import { jobTrackerQuery } from '../jobs/job-queries';
import { dayLabel, jobStrip, leadOutcomes, openLeads, QUEUE_SECTION_ID, queueSplit, salesThisWeek, shopWeek, type StockPart, stockSplit } from './decision-figures';
import { ageingAlertQuery, goldLocationsQuery, leadsWeekQuery, lateLeadsQuery, openLeadsQuery, ownerQueueQuery, salesQuery } from './decisions-queries';
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const wordCls: Record<VisualTone, string> = { stop: 'text-stop', wait: 'text-wait', live: 'text-live', neutral: 'text-ink-3' };
/** A status word always comes with an icon, so colour is never the only signal. */
function Status({ tone, icon: Icon, children }: { tone: VisualTone; icon: LucideIcon; children: ReactNode }) {
  return (
    <span className={cn('inline-flex min-w-0 items-start gap-1 text-sm font-semibold leading-tight', wordCls[tone])}>
      <Icon aria-hidden className="mt-px size-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
/** Where each tile opens. `opens` names the destination for screen readers. The Needs you tile has no route: it jumps to the queue on this page. */
export const TILE_TARGETS = {
  needsYou: { opens: 'the cards below' },
  stock: { opens: 'Showroom stock', route: 'stock' },
  sales: { opens: 'Stock-out', route: 'stock-out' },
  leads: { opens: 'Leads', route: 'leads' },
  jobs: { opens: 'Karigar jobs', route: 'job-tracker' },
} as const satisfies Record<string, { opens: string; route?: RouteId; params?: Record<string, string> }>;
type TileKey = keyof typeof TILE_TARGETS;
/**
 * A tile opens its page. The label row is the real button; its ::after stretches over the whole tile so the tile is the click target,
 * while the charts stay plain markup (a button cannot hold them).
 */
function Tile({
  icon,
  tone,
  label,
  target,
  onOpen,
  expanded,
  wide,
  children,
}: {
  icon: LucideIcon;
  tone: VisualTone;
  label: string;
  target: TileKey;
  onOpen: () => void;
  /** Set only on a tile that shows or hides content on this page instead of opening another. */
  expanded?: boolean;
  /** Spans the whole row. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'group relative flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-3 transition-colors hover:border-gold hover:bg-gold-soft active:bg-gold-soft has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold sm:p-4',
        wide ? 'col-span-2 lg:col-span-4' : '[&:last-child:nth-child(odd)]:col-span-2 lg:[&:last-child:nth-child(odd)]:col-span-1',
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-expanded={expanded}
        className="flex min-h-[44px] w-full items-center gap-2 text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
      >
        <IconBadge icon={icon} tone={tone} size="sm" />
        <span className="min-w-0 text-[13px] font-semibold leading-tight text-ink-3">
          {label}
          <span className="sr-only">{`${expanded === undefined ? ', open' : expanded ? ', hide' : ', show'} ${TILE_TARGETS[target].opens}`}</span>
        </span>
        <ChevronRight
          aria-hidden
          className={cn('ml-auto size-4 shrink-0 text-ink-4 transition-transform group-hover:text-gold-ink', expanded && 'rotate-90')}
        />
      </button>
      {children}
    </div>
  );
}
/** Opens a tile's page, or does nothing for the Needs you tile (that one has no route). */
function useOpen(target: Exclude<TileKey, 'needsYou'>): () => void {
  const { go } = useNavigation();
  const t: { route: RouteId; params?: Record<string, string> } = TILE_TARGETS[target];
  return () => go(t.route, t.params);
}
/** After the queue is shown again, bring it into view once it is no longer hidden. */
const showQueue = (): void => {
  requestAnimationFrame(() => {
    const el = document.getElementById(QUEUE_SECTION_ID);
    el?.scrollIntoView({ block: 'start' });
    el?.focus({ preventScroll: true });
  });
};
/** The Needs you tile shows or hides the stopped and late cards below the snapshot; the page owns that state. */
export type QueueToggle = { queueOpen: boolean; onToggleQueue: () => void };
const bigNumber = 'font-mono text-2xl font-semibold leading-none text-ink tabular';
function NeedsYouTile({ queueOpen, onToggleQueue }: QueueToggle) {
  const { data } = useQuery(ownerQueueQuery);
  if (!data) return null;
  const s = queueSplit(data);
  const label =
    s.state === 'clear' ? 'All clear: nothing is stopped or late' : `${plural(s.blocking, 'card')} stopped, ${plural(s.late, 'card')} late`;
  const tone: VisualTone = s.state === 'stopped' ? 'stop' : s.state === 'late' ? 'wait' : 'live';
  return (
    <Tile icon={Siren} tone={tone} label="Needs you" target="needsYou"
      expanded={queueOpen}
      onOpen={() => {
        if (!queueOpen) showQueue();
        onToggleQueue();
      }}
    >
      <div className="flex items-center gap-3">
        <Donut
          size={60}
          label={label}
          segments={s.state === 'clear' ? [{ value: 1, tone: 'live' }] : [{ value: s.blocking, tone: 'stop' }, { value: s.late, tone: 'wait' }]}
        >
          {s.state === 'clear' ? <CircleCheck aria-hidden className="size-6 text-live" /> : <span className={bigNumber}>{s.total}</span>}
        </Donut>
        <div className="flex min-w-0 flex-col gap-0.5">
          {s.state === 'clear' ? (
            <Status tone="live" icon={CircleCheck}>
              All clear
            </Status>
          ) : (
            <>
              {s.blocking > 0 && (
                <Status tone="stop" icon={OctagonAlert}>
                  {s.blocking} stopped
                </Status>
              )}
              {s.late > 0 && (
                <Status tone="wait" icon={Clock}>
                  {s.late} late
                </Status>
              )}
            </>
          )}
        </div>
      </div>
    </Tile>
  );
}
const iconCls: Record<VisualTone, string> = { stop: 'text-stop', wait: 'text-wait', live: 'text-live', neutral: 'text-ink-3' };
/** Grams without the trailing zeros: "1650.8000" -> "1,650.8". */
const shortGrams = (g: string): string => groupGrams(g.replace(/\.?0+$/, ''));
const PART_STYLE: Record<StockPart, { bg: string; icon: LucideIcon; iconCls: string; word: string }> = {
  showroom: { bg: 'bg-gold', icon: Store, iconCls: 'text-gold-ink', word: 'showroom' },
  aged: { bg: 'bg-wait', icon: Clock, iconCls: 'text-wait', word: 'aged' },
  karigars: { bg: 'bg-ink-2', icon: Hammer, iconCls: 'text-ink-2', word: 'with karigars' },
};
/** Pure gold on hand in grams: showroom, aged and with karigars. No read gives a value, so no rupees are shown. */
function StockTile() {
  const open = useOpen('stock');
  const gold = useQuery(goldLocationsQuery).data;
  const ageing = useQuery(ageingAlertQuery).data;
  if (!gold) return null;
  const alert = ageing?.alert ?? null;
  const split = stockSplit({ floorG: gold.floor.pureGoldG, agedG: alert?.pureGoldG ?? '0', karigarsG: gold.withKarigars.goldG });
  // Until the ageing read answers, the aged part is unknown: the whole floor reads as showroom and no aged row is drawn.
  const parts = split.parts.filter((p) => p.key !== 'aged' || ageing !== undefined);
  const agedPart = split.parts[1];
  const words = (p: (typeof parts)[number]) => (p.key === 'aged' && alert ? `aged over ${alert.thresholdDays} days` : PART_STYLE[p.key].word);
  const label = parts.map((p) => `${PART_STYLE[p.key].word} ${Math.round(p.pct)}%`).join(', ');
  return (
    <Tile icon={Gem} tone={agedPart.units > 0 ? 'wait' : 'live'} label="Stock on hand" target="stock" onOpen={open}>
      <p className={bigNumber}>
        {shortGrams(split.totalG)}
        <span className="ml-1 font-sans text-sm font-normal text-ink-3">g</span>
      </p>
      <SegmentBar label={label.charAt(0).toUpperCase() + label.slice(1)} segments={parts.map((p) => ({ pct: p.pct, className: PART_STYLE[p.key].bg }))} />
      <ul className="flex flex-col gap-1">
        {parts.map((p) => {
          const { icon: Icon } = PART_STYLE[p.key];
          const none = p.key === 'aged' && p.units === 0;
          return (
            <li key={p.key} className="flex items-start gap-1.5 text-[13px] leading-tight">
              <Icon aria-hidden className={cn('mt-px size-4 shrink-0', none ? 'text-ink-4' : PART_STYLE[p.key].iconCls)} />
              <span className="min-w-0 text-ink-3">
                {none ? (
                  'None over the limit'
                ) : (
                  <>
                    <span className="font-mono font-medium text-ink">{shortGrams(p.g)} g</span> {words(p)}
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-[13px] text-ink-3">Pure gold in grams</p>
    </Tile>
  );
}
function Counter({ icon: Icon, tone, value, caption }: { icon: LucideIcon; tone: VisualTone; value: string; caption: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="flex items-center gap-2">
        <Icon aria-hidden className={cn('size-5 shrink-0', iconCls[tone])} />
        <span className={bigNumber}>{value}</span>
      </p>
      <p className="text-[13px] leading-tight text-ink-3">{caption}</p>
    </div>
  );
}
/** The leads decided this week from the owner's audit trail; null while that read has no data. */
function useLeadOutcomes() {
  const week = shopWeek(useSession().serverNow());
  const audit = useQuery(leadsWeekQuery(week.start, week.end)).data;
  return audit ? leadOutcomes(audit.items, audit.nextCursor) : null;
}
/** What went out this week and what was lost. A stock-out here is a sale; nothing records an enquiry the shop could not supply. */
function SalesTile() {
  const open = useOpen('sales');
  const week = shopWeek(useSession().serverNow());
  const sales = useQuery(salesQuery).data;
  const outcomes = useLeadOutcomes();
  if (!sales) return null;
  const sold = salesThisWeek(sales.items, sales.nextCursor, week);
  const plus = (n: number, capped: boolean) => `${n}${capped ? '+' : ''}`;
  const lostTone: VisualTone = outcomes && outcomes.lost > 0 ? 'wait' : 'neutral';
  return (
    <Tile icon={ReceiptText} tone={outcomes && outcomes.lost > 0 ? 'wait' : sold.pieces > 0 ? 'live' : 'neutral'} label="Sold and lost enquiries" target="sales" onOpen={open}>
      <Counter icon={ReceiptText} tone={sold.pieces > 0 ? 'live' : 'neutral'} value={plus(sold.pieces, sold.capped)} caption={`${sold.pieces === 1 && !sold.capped ? 'piece' : 'pieces'} sold this week`} />
      {outcomes && (
        <Counter icon={UserX} tone={lostTone} value={plus(outcomes.lost, outcomes.capped)} caption={`${outcomes.lost === 1 && !outcomes.capped ? 'enquiry' : 'enquiries'} lost this week`} />
      )}
    </Tile>
  );
}
/** Leads that became orders against leads lost this week, and the leads waiting for a reply. */
function LeadsTile() {
  const open = useOpen('leads');
  const leads = useQuery(openLeadsQuery).data;
  const late = useQuery(lateLeadsQuery).data;
  const out = useLeadOutcomes();
  if (!leads) return null;
  const waiting = openLeads({ glance: leads.counts.glance, rows: leads.items, nextCursor: leads.nextCursor });
  const lateCount = late?.count ?? 0;
  const plus = (n: number, capped: boolean) => `${n}${capped ? '+' : ''}`;
  const tone: VisualTone = lateCount > 0 ? 'wait' : 'neutral';
  return (
    <Tile icon={MessageCircle} tone={tone} label="Lead conversion" target="leads" onOpen={open}>
      {out && (
        <>
          <div className="flex items-center gap-3">
            <Donut
              size={60}
              label={out.decided === 0 ? 'No leads decided this week' : `${out.won} of ${out.decided} decided leads won, ${out.lost} lost${out.capped ? ', and more not counted' : ''}`}
              segments={[{ value: out.won, tone: 'live' }, { value: out.lost, tone: 'stop' }]}
            >
              <span className="font-mono text-[15px] font-semibold leading-none text-ink tabular">{out.winPct === null ? '–' : `${out.winPct}%`}</span>
            </Donut>
            {out.decided > 0 && (
              <div className="flex min-w-0 flex-col gap-0.5">
                <Status tone="live" icon={CircleCheck}>
                  {plus(out.won, out.capped)} won
                </Status>
                <Status tone="stop" icon={CircleX}>
                  {plus(out.lost, out.capped)} lost
                </Status>
              </div>
            )}
          </div>
          <p className="text-[13px] leading-tight text-ink-3">{out.decided === 0 ? 'No leads decided yet' : 'leads decided this week'}</p>
        </>
      )}
      <div className="flex flex-col gap-0.5">
        <Status tone={waiting.waiting > 0 ? 'wait' : 'neutral'} icon={MessageCircle}>
          {plus(waiting.waiting, waiting.capped)} waiting for a reply
        </Status>
        {late && (
          <Status tone={lateCount > 0 ? 'stop' : 'neutral'} icon={Clock}>
            {lateCount} late
          </Status>
        )}
      </div>
    </Tile>
  );
}
/** Open jobs by the day they are due: an Earlier cell for late jobs dated before this week, then Monday to Sunday. */
function JobsTile() {
  const open = useOpen('jobs');
  const week = shopWeek(useSession().serverNow());
  const tracker = useQuery(jobTrackerQuery()).data;
  if (!tracker) return null;
  const strip = jobStrip(tracker, week);
  const dayTone = (d: (typeof strip.days)[number]): VisualTone => (d.overdue > 0 ? 'stop' : d.today && d.count > 0 ? 'wait' : 'neutral');
  const label = `${plural(strip.dueThisWeek, 'job')} due this week, ${strip.overdue} overdue`;
  return (
    <Tile icon={Hammer} tone={strip.overdue > 0 ? 'stop' : 'live'} label="Jobs due this week" target="jobs" onOpen={open} wide>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className={bigNumber}>
          {strip.dueThisWeek}
          <span className="ml-1.5 font-sans text-sm font-normal text-ink-3">due this week</span>
        </p>
        {strip.overdue > 0 ? (
          <Status tone="stop" icon={OctagonAlert}>
            {strip.overdue} overdue
          </Status>
        ) : (
          <Status tone="live" icon={CircleCheck}>
            None overdue
          </Status>
        )}
      </div>
      <WeekStrip
        label={label}
        earlier={{ count: strip.earlier.count, tone: strip.earlier.count > 0 ? 'stop' : 'neutral' }}
        days={strip.days.map((d) => ({ key: d.date, ...dayLabel(d.date), count: d.count, tone: dayTone(d), today: d.today }))}
      />
    </Tile>
  );
}
/** The owner's glance: five tiles from reads the page makes. A tile shows only once its core read has data. */
export function OwnerSnapshot({ queueOpen, onToggleQueue }: QueueToggle) {
  const reads = [
    useQuery(ownerQueueQuery).data,
    useQuery(goldLocationsQuery).data,
    useQuery(salesQuery).data,
    useQuery(openLeadsQuery).data,
    useQuery(jobTrackerQuery()).data,
  ];
  if (!reads.some(Boolean)) return null;
  return (
    <section aria-label="At a glance" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <NeedsYouTile queueOpen={queueOpen} onToggleQueue={onToggleQueue} />
      <StockTile />
      <SalesTile />
      <LeadsTile />
      <JobsTile />
    </section>
  );
}
