import { journeyDateLabel } from '@goldsmith/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useNavigation } from '../../shell/navigation';
import { Button, Card, cn, PageHeader, QueryBoundary } from '../ui';
import { type ApprovalChip, type ApprovalRow, approvalListInput } from './approval-queries';
const CHIPS: { id: ApprovalChip; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'closed', label: 'Closed' },
];
/** One shared grid so the heading and every row line up. */
const GRID = 'grid grid-cols-[7.5rem_minmax(0,1fr)_6rem_6.5rem_7.5rem_minmax(0,12rem)] items-center gap-3';
/** The empty sentence of a chip. */
export const emptyLine = (chip: ApprovalChip): string =>
  chip === 'open' ? 'Nothing is out on approval. Send jewellery on approval and the memo appears here.' : 'No memo has been closed yet.';
/** The status words of a memo as the server wrote them; an overdue memo is red and bold. */
export function StatusWords({ row }: { row: Pick<ApprovalRow, 'state' | 'label'> }) {
  return <span className={cn('text-sm', row.state === 'overdue' ? 'font-bold text-stop' : 'text-ink-2')}>{row.label}</span>;
}
/** On approval (jewellery out with customers): one row per memo, open ones first by due date. */
export function ApprovalsList() {
  const { go } = useNavigation();
  const [chip, setChip] = useState<ApprovalChip>('open');
  const list = usePagedQuery({ op: 'listApprovals', input: approvalListInput(chip) });
  return (
    <div>
      <PageHeader
        title="On approval"
        subtitle="Jewellery that is out with customers. Each memo ends with every piece back in the store or sold."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => go('approval-new')}>
            Send jewellery on approval
          </Button>
        }
      />
      <fieldset className="m-0 mb-4 flex gap-2 border-0 p-0" aria-label="Memos">
        {CHIPS.map((c) => (
          <Button key={c.id} size="sm" variant={chip === c.id ? 'primary' : 'secondary'} aria-pressed={chip === c.id} onClick={() => setChip(c.id)}>
            {c.label}
          </Button>
        ))}
      </fieldset>
      <QueryBoundary label="memos" query={pagedBoundaryQuery(list)}>
        {list.items.length === 0 ? (
          <Card>
            <p className="text-[15px] text-ink-2">{emptyLine(chip)}</p>
          </Card>
        ) : (
          <Card padded={false}>
            <div className={cn(GRID, 'border-b border-line px-4 py-2 text-xs font-bold uppercase tracking-[0.1em] text-ink-4')}>
              <span>Memo</span>
              <span>Customer</span>
              <span>Settled</span>
              <span className="text-right">Net</span>
              <span>Due</span>
              <span>Status</span>
            </div>
            <ul className="divide-y divide-line">
              {list.items.map((m) => (
                <li key={m.id}>
                  <button type="button" className={cn(GRID, 'w-full px-4 py-3 text-left hover:bg-paper')} onClick={() => go('approval-memo', { approvalId: m.id })}>
                    <span className="font-mono text-[15px] font-semibold text-ink">{m.id}</span>
                    <span className="min-w-0 text-[15px] text-ink">
                      <span className="block truncate">{m.customer.name}</span>
                      {m.heldCount > 0 && (
                        <span className="mt-1 inline-block rounded-full border border-wait/30 bg-wait-soft px-2 py-0.5 text-xs font-semibold text-wait">
                          Weight differs · {m.heldCount}
                        </span>
                      )}
                    </span>
                    <span className="text-sm tabular text-ink-2">
                      {m.settledCount}/{m.pieceCount} pieces
                    </span>
                    <span className="text-right font-mono text-sm tabular text-ink">{m.netG} g</span>
                    <span className="text-sm text-ink-2">{journeyDateLabel(m.dueDate)}</span>
                    <StatusWords row={m} />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {list.hasMore && (
          <Button className="mt-4" disabled={list.loadingMore} onClick={list.loadMore}>
            {list.loadingMore ? 'Loading…' : 'Load more memos'}
          </Button>
        )}
      </QueryBoundary>
    </div>
  );
}
