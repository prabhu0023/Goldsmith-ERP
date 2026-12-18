import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, cn, Disclosure, IconBadge } from '../ui';

const edge = { stop: 'border-l-stop', wait: 'border-l-wait' } as const;

interface Props {
  tone: 'stop' | 'wait';
  title: string;
  /** A picture for the kind of card; the title still says it in words. */
  icon?: LucideIcon;
  /** Clamped to two lines. */
  detail?: string;
  /** Why it needs the owner. Behind a closed disclosure; none is drawn when empty. */
  note?: string | null;
  primary: { label: string; onClick: () => void };
  /** A second action, for example the clear button of a problem. */
  secondary?: ReactNode;
  className?: string;
}

/** One queue card: the sentence, one primary action, the reasoning on request. */
export function DecisionCard({ tone, title, icon, detail, note, primary, secondary, className }: Props) {
  return (
    <article className={cn('flex flex-col gap-3 rounded-xl border border-line border-l-4 bg-surface p-4 sm:flex-row sm:items-start sm:gap-4', edge[tone], className)}>
      {icon && <IconBadge icon={icon} tone={tone} className="sm:mt-0.5" />}
      <div className="min-w-0 flex-1">
        <h4 className="text-[15px] font-semibold text-ink">{title}</h4>
        {detail && <p title={detail} className="mt-0.5 line-clamp-2 text-sm text-ink-3">{detail}</p>}
        {note && (
          <Disclosure variant="inline" title="Why this needs you" className="mt-1">
            <p className="text-sm text-ink-3">{note}</p>
          </Disclosure>
        )}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button variant={tone === 'stop' ? 'primary' : 'secondary'} className="min-h-[44px] w-full sm:min-h-11 sm:w-auto" onClick={primary.onClick}>
          {primary.label}
        </Button>
        {secondary && <div className="[&>div]:w-full [&>div]:items-stretch sm:[&>div]:w-auto">{secondary}</div>}
      </div>
    </article>
  );
}
