import { ArrowRight } from 'lucide-react';
import { Button, cn, StatusChip } from '../ui';
import { isLate, metaLine, primaryLabel, rowChip, urgentRow } from './lead-list';
import type { LeadRow } from './lead-rows';
const edge = { stop: 'border-l-stop', wait: 'border-l-wait', live: 'border-l-live', closed: 'border-l-line-2' } as const;
/** One lead: who and what, one label with how old and where from, one button. The rest is in the lead itself. */
export function LeadRowCard({ lead: l, nowMs, onOpen }: { lead: LeadRow; nowMs: number; onOpen: () => void }) {
  const chip = rowChip(l, nowMs);
  return (
    <article
      data-lead={l.leadId}
      className={cn('flex items-center gap-3 rounded-xl border border-line border-l-4 bg-surface p-4 sm:gap-4', edge[chip.tone])}
    >
      <div className="min-w-0 flex-1">
        <h4 className="break-words text-[15px] font-semibold text-ink">{l.title}</h4>
        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-ink-3">
          <span title={isLate(l) ? l.sla?.label : undefined}>
            <StatusChip tone={chip.tone} label={chip.label} />
          </span>
          <span>{metaLine(l, nowMs)}</span>
        </p>
      </div>
      <Button
        variant={urgentRow(l) ? 'primary' : 'secondary'}
        icon={<ArrowRight size={16} aria-hidden />}
        className="min-h-[44px] w-24 shrink-0 flex-row-reverse sm:w-28"
        aria-label={`${primaryLabel(l)}: ${l.title}`}
        onClick={onOpen}
      >
        {primaryLabel(l)}
      </Button>
    </article>
  );
}
