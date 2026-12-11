import type { JourneyStep } from '@goldsmith/shared';
import { cn } from '../ui';

const MARK: Record<JourneyStep['state'], { glyph: string; word: string; tone: string }> = {
  done: { glyph: '✓', word: 'done', tone: 'border-live bg-live-soft text-live' },
  now: { glyph: '●', word: 'now', tone: 'border-gold bg-gold-soft text-gold-ink' },
  todo: { glyph: '', word: 'to do', tone: 'border-line-2 bg-surface text-ink-4' },
  stopped: { glyph: '✕', word: 'stopped', tone: 'border-stop bg-stop-soft text-stop' },
};

/** "2 Dec" from an ISO time, in the shop's time zone, no year (the year is in the lead). */
export function stepDay(at: string): string {
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

/**
 * The steps of one lead line as a vertical timeline: done steps tick with their day, the step
 * the work is at is marked "now", the rest wait. State is also written for screen readers.
 */
export function JourneyTimeline({ steps, label }: { steps: readonly JourneyStep[]; label: string }) {
  return (
    <ol aria-label={label} className="mt-3 space-y-0">
      {steps.map((step, i) => {
        const mark = MARK[step.state];
        const last = i === steps.length - 1;
        return (
          <li key={step.key} className="flex gap-3" aria-current={step.state === 'now' ? 'step' : undefined}>
            <div className="flex flex-col items-center">
              <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold', mark.tone)} aria-hidden>
                {mark.glyph}
              </span>
              {!last && <span className={cn('w-px flex-1 min-h-3', step.state === 'done' ? 'bg-live' : 'bg-line-2')} aria-hidden />}
            </div>
            <div className={cn('min-w-0 pb-3', last && 'pb-0')}>
              <p className={cn('text-sm', step.state === 'todo' ? 'text-ink-3' : 'font-semibold text-ink')}>
                {step.label}
                <span className="sr-only"> ({mark.word})</span>
                {step.at && <span className="ml-2 font-normal text-ink-3">{stepDay(step.at)}</span>}
              </p>
              {step.note && <p className="text-xs text-ink-3">{step.note}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
