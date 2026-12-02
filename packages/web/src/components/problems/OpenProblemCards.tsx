import { problemRaisedLine } from '@goldsmith/shared';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useAction } from '../../query/use-action';
import { ActionButton, ActionError, Button, QueryBoundary } from '../ui';
import { CLEAR_WORDS } from './ProblemBanner';
import { clearProblemAction, OPEN_PROBLEMS_PAGED, type ProblemView, shopHhmm } from './problem-queries';
/**
 * The owner's cards for raised problems (EP-24-S8), oldest first, in the "Nothing moves until you
 * answer" block: who stopped what, the text as typed, when, and "Clear it and start again".
 */
export function OpenProblemCards() {
  const list = usePagedQuery(OPEN_PROBLEMS_PAGED);
  return (
    <QueryBoundary label="raised problems" query={pagedBoundaryQuery(list)}>
      <ProblemCardList problems={list.items} />
      {list.hasMore && (
        <Button className="mt-3" disabled={list.loadingMore} onClick={list.loadMore}>
          {list.loadingMore ? 'Loading…' : 'Load more problems'}
        </Button>
      )}
    </QueryBoundary>
  );
}
export function ProblemCardList({ problems }: { problems: readonly ProblemView[] }) {
  const clear = useAction(clearProblemAction);
  if (problems.length === 0) return null;
  return (
    <div className="space-y-3">
      {problems.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-line border-l-4 border-l-stop bg-surface p-4">
          <div className="min-w-[14rem] flex-1">
            {/* problemCardTitle, worded by the server */}
            <p className="text-[15px] font-semibold text-ink">{p.title}</p>
            <p className="mt-0.5 text-sm italic text-ink-3">“{p.text}”</p>
            <p className="text-sm text-ink-3">{problemRaisedLine(p.raisedByRole ?? 'staff', shopHhmm(p.raisedAt))}</p>
          </div>
          <ActionButton variant="primary" busy={clear.busy} onClick={() => void clear.run({ problemId: p.id })}>
            {CLEAR_WORDS}
          </ActionButton>
        </div>
      ))}
      <ActionError refusal={clear.refusal} maybeNotSaved={clear.maybeNotSaved} onRetry={() => void clear.retry()} busy={clear.busy} />
    </div>
  );
}
