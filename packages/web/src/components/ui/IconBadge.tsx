import type { LucideIcon } from 'lucide-react';
import { cn } from './cn';
export type VisualTone = 'stop' | 'wait' | 'live' | 'neutral';
const toneCls: Record<VisualTone, string> = {
  stop: 'bg-stop-soft text-stop',
  wait: 'bg-wait-soft text-wait',
  live: 'bg-live-soft text-live',
  neutral: 'bg-closed-soft text-ink-2',
};
const sizeCls = { sm: 'size-8', md: 'size-10', lg: 'size-12' } as const;
const iconCls = { sm: 'size-4', md: 'size-5', lg: 'size-6' } as const;
interface Props {
  icon: LucideIcon;
  tone: VisualTone;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}
/** A round, tinted badge around an icon. Decoration only: the words beside it say the same thing. */
export function IconBadge({ icon: Icon, tone, size = 'md', className }: Props) {
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-full', toneCls[tone], sizeCls[size], className)}>
      <Icon className={iconCls[size]} strokeWidth={2} />
    </span>
  );
}
