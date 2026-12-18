import { cn } from './cn';
interface Props {
  /** `className` is a full static background class such as `bg-live`. */
  segments: { pct: number; className: string }[];
  /** A sentence with the figures, for example "Floor 64%, with karigars 36%". */
  label: string;
  className?: string;
}
/** A single bar split by share. A segment of 0% is left out; a tiny one keeps 2% so it stays visible. */
export function SegmentBar({ segments, label, className }: Props) {
  return (
    <div role="img" aria-label={label} className={cn('flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-closed-soft', className)}>
      {segments
        .filter((s) => Number.isFinite(s.pct) && s.pct > 0)
        .map((s) => (
          <div key={s.className} className={cn('h-full first:rounded-l-full last:rounded-r-full', s.className)} style={{ width: `${Math.max(2, Math.min(100, s.pct))}%` }} />
        ))}
    </div>
  );
}
