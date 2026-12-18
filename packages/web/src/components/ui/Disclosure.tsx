import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './cn';

interface Props {
  title: ReactNode;
  /** One short line under the title in the card variant. */
  hint?: ReactNode;
  defaultOpen?: boolean;
  /** `card` is a bordered surface; `inline` is a link-style row. */
  variant?: 'card' | 'inline';
  className?: string;
  children: ReactNode;
}

/**
 * Closed-by-default detail. A native `<details>`: it works without script, the keyboard opens it,
 * and the hidden text stays in the markup.
 */
export function Disclosure({ title, hint, defaultOpen, variant = 'card', className, children }: Props) {
  const card = variant === 'card';
  return (
    <details open={defaultOpen || undefined} className={cn('group', card && 'rounded-xl border border-line bg-surface', className)}>
      <summary
        className={cn(
          'flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden',
          card ? 'justify-between gap-3 px-5 py-3' : 'w-fit text-sm font-semibold text-gold-ink',
        )}
      >
        <span className="min-w-0">
          <span className={cn('block', card && 'text-[15px] font-semibold text-ink')}>{title}</span>
          {hint && <span className="block text-sm font-normal text-ink-3">{hint}</span>}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className={cn(card ? 'border-t border-line p-5' : 'pb-1 pt-1')}>{children}</div>
    </details>
  );
}
