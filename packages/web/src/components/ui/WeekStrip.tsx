import { History } from 'lucide-react';
import { cn } from './cn';
import type { VisualTone } from './IconBadge';
const toneCls: Record<VisualTone, string> = {
  stop: 'bg-stop-soft text-stop',
  wait: 'bg-wait-soft text-wait',
  live: 'bg-live-soft text-live',
  neutral: 'bg-closed-soft text-ink-3',
};
interface Day {
  key: string;
  /** One letter, for example "M". */
  weekday: string;
  /** The day of the month, for example "7". */
  dayNum: string;
  count: number;
  tone: VisualTone;
  today: boolean;
}
interface Props {
  /** A sentence with the figures, for example "4 jobs due this week, 2 overdue". The cells repeat it as pictures only. */
  label: string;
  /** What fell due before the first day. */
  earlier: { count: number; tone: VisualTone };
  days: Day[];
  className?: string;
}
const cell = 'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1.5 text-[13px] leading-none';
const countOf = (n: number) => <span className={cn('font-mono tabular', n > 0 ? 'font-semibold' : 'font-normal')}>{n > 0 ? n : '–'}</span>;
/** A row of day cells with a count each: an "earlier" cell, then the days of the week. Words come from `label`; the cells are decoration. */
export function WeekStrip({ label, earlier, days, className }: Props) {
  return (
    <div role="img" aria-label={label} className={cn('flex w-full gap-1', className)}>
      <div aria-hidden className={cn(cell, toneCls[earlier.tone])}>
        <span className="flex items-center gap-0.5 text-[11px] font-medium">
          <History className="size-3.5 shrink-0" />
          <span className="hidden sm:inline">Earlier</span>
        </span>
        {countOf(earlier.count)}
      </div>
      {days.map((d) => (
        <div key={d.key} aria-hidden className={cn(cell, toneCls[d.tone], d.today && 'ring-2 ring-gold')}>
          <span className={cn('text-[11px]', d.today ? 'font-bold' : 'font-medium')}>{d.weekday}</span>
          <span className="font-mono tabular text-[11px] opacity-80">{d.dayNum}</span>
          {countOf(d.count)}
        </div>
      ))}
    </div>
  );
}
