import type { ReactNode } from 'react';
import { cn } from './cn';
import type { VisualTone } from './IconBadge';
const strokeCls: Record<VisualTone, string> = {
  stop: 'stroke-stop',
  wait: 'stroke-wait',
  live: 'stroke-live',
  neutral: 'stroke-ink-4',
};
interface Props {
  segments: { value: number; tone: VisualTone }[];
  /** Pixel size of the square. */
  size?: number;
  /** A sentence that says what the ring shows, for example "2 stopped, 1 late". */
  label: string;
  /** The centre: usually the big number. */
  children?: ReactNode;
  className?: string;
}
/** A ring of tone segments over a track. With nothing to show it draws the track only. */
export function Donut({ segments, size = 72, label, children, className }: Props) {
  const parts = segments.map((s) => ({ ...s, value: Number.isFinite(s.value) && s.value > 0 ? s.value : 0 }));
  const total = parts.reduce((sum, s) => sum + s.value, 0);
  let before = 0;
  return (
    <div role="img" aria-label={label} className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 36 36" className="size-full -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r="15.9155" fill="none" strokeWidth="4" className="stroke-closed-soft" />
        {total > 0 &&
          parts
            .filter((s) => s.value > 0)
            .map((s) => {
              const len = (s.value / total) * 100;
              const offset = -before;
              before += len;
              return (
                <circle
                  key={`${s.tone}-${offset}`}
                  cx="18"
                  cy="18"
                  r="15.9155"
                  fill="none"
                  strokeWidth="4"
                  pathLength={100}
                  strokeDasharray={`${len} ${100 - len}`}
                  strokeDashoffset={offset}
                  className={strokeCls[s.tone]}
                />
              );
            })}
      </svg>
      {children && <div className="absolute inset-0 flex items-center justify-center">{children}</div>}
    </div>
  );
}
