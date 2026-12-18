import { cn } from './cn';
import type { VisualTone } from './IconBadge';
const fillCls: Record<VisualTone, string> = {
  stop: 'bg-stop',
  wait: 'bg-wait',
  live: 'bg-live',
  neutral: 'bg-ink-4',
};
interface Props {
  fillPct: number;
  markPct: number;
  tone: VisualTone;
  className?: string;
}
const edge = (n: number): number => (Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0);
/** A track, a fill and a tick (a value against its limit). Decoration: the text beside it gives the reading. */
export function BulletBar({ fillPct, markPct, tone, className }: Props) {
  return (
    <div aria-hidden className={cn('relative h-2 w-full rounded-full bg-closed-soft', className)}>
      <div className={cn('h-full rounded-full', fillCls[tone])} style={{ width: `${edge(fillPct)}%` }} />
      <div className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded bg-ink" style={{ left: `${edge(markPct)}%` }} />
    </div>
  );
}
