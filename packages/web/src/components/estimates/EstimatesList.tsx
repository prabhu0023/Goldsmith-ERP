import { journeyDateLabel, shopDate } from '@goldsmith/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { Button, Card, cn, PageHeader, QueryBoundary } from '../ui';
import { ESTIMATE_CHIPS, type EstimateChip, estimateListInput, statusWords } from './estimate-queries';
/** One shared grid so the heading and every row line up. */
const GRID = 'grid grid-cols-[8rem_minmax(0,1fr)_6rem_7.5rem_7.5rem_minmax(0,11rem)] items-center gap-3';
/** The empty sentence of a chip. */
export const emptyLine = (chip: EstimateChip): string =>
  chip === 'pending'
    ? 'No estimate is waiting for approval. Make an estimate and it appears here.'
    : chip === 'approved'
      ? 'No approved estimate is waiting for the sale.'
      : 'No estimate has been sold yet.';
/** Estimates: one row per estimate, newest first, under the Pending, Approved and Sold chips. */
export function EstimatesList() {
  const { go } = useNavigation();
  const { inTeam } = useSession();
  const [chip, setChip] = useState<EstimateChip>('pending');
  const list = usePagedQuery({ op: 'listEstimates', input: estimateListInput(chip) });
  return (
    <div>
      <PageHeader
        title="Estimates"
        subtitle="Wholesale estimates by touch. Someone other than the maker approves each one, then finance sells it."
        actions={
          inTeam('sales') && (
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => go('estimate-new')}>
              Make an estimate
            </Button>
          )
        }
      />
      <fieldset className="m-0 mb-4 flex gap-2 border-0 p-0" aria-label="Estimates">
        {ESTIMATE_CHIPS.map((c) => (
          <Button key={c.id} size="sm" variant={chip === c.id ? 'primary' : 'secondary'} aria-pressed={chip === c.id} onClick={() => setChip(c.id)}>
            {c.label}
          </Button>
        ))}
      </fieldset>
      <QueryBoundary label="estimates" query={pagedBoundaryQuery(list)}>
        {list.items.length === 0 ? (
          <Card>
            <p className="text-[15px] text-ink-2">{emptyLine(chip)}</p>
          </Card>
        ) : (
          <Card padded={false}>
            <div className={cn(GRID, 'border-b border-line px-4 py-2 text-xs font-bold uppercase tracking-[0.1em] text-ink-4')}>
              <span>Estimate</span>
              <span>Customer</span>
              <span>Pieces</span>
              <span className="text-right">Fine gold</span>
              <span>Made</span>
              <span>Status</span>
            </div>
            <ul className="divide-y divide-line">
              {list.items.map((e) => (
                <li key={e.id}>
                  <button type="button" className={cn(GRID, 'w-full px-4 py-3 text-left hover:bg-paper')} onClick={() => go('estimate-view', { estimateId: e.id })}>
                    <span className="font-mono text-[15px] font-semibold text-ink">{e.id}</span>
                    <span className="min-w-0 text-[15px] text-ink">
                      <span className="block truncate">{e.customer.name}</span>
                      <span className="block truncate text-xs text-ink-3">by {e.createdByName}</span>
                    </span>
                    <span className="text-sm tabular text-ink-2">{e.pieceCount}</span>
                    <span className="text-right font-mono text-sm tabular text-ink">{e.fineGold} g</span>
                    <span className="text-sm text-ink-2">{journeyDateLabel(shopDate(Date.parse(e.createdAt)))}</span>
                    <span className="text-sm text-ink-2">
                      {statusWords(e.status)}
                      {e.stockOutId ? <span className="block font-mono text-xs text-ink-3">{e.stockOutId}</span> : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {list.hasMore && (
          <Button className="mt-4" disabled={list.loadingMore} onClick={list.loadMore}>
            {list.loadingMore ? 'Loading…' : 'Load more estimates'}
          </Button>
        )}
      </QueryBoundary>
    </div>
  );
}
