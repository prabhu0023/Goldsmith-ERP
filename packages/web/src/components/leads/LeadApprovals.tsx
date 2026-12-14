import { approvalMemoSteps, journeyDateLabel } from '@goldsmith/shared';
import { defineQuery } from '../../query/query-client';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { StatusWords } from '../approvals/ApprovalsList';
import { type ApprovalLine, type ApprovalRow, approvalQuery } from '../approvals/approval-queries';
import { Button, Card, DrawerSection, SectionLabel } from '../ui';
import { JourneyTimeline } from './JourneyTimeline';
/** Every memo sent for one lead, open and closed, as listApprovals answers it. */
export const leadApprovalsQuery = (leadId: string) => defineQuery({ op: 'listApprovals', input: { leadId, status: 'all' }, enabled: leadId !== '' });
/** "Returned 2 · Sold 1" from the lines of a memo; empty while nothing has been settled. */
export function outcomeLine(lines: readonly Pick<ApprovalLine, 'status'>[]): string {
  const returned = lines.filter((l) => l.status === 'returned').length;
  const sold = lines.filter((l) => l.status === 'sold').length;
  return returned + sold === 0 ? '' : `Returned ${returned} · Sold ${sold}`;
}
/** The day the last piece came back, when the memo is closed and a piece came back; sold pieces carry no day here. */
const lastReturnAt = (lines: readonly Pick<ApprovalLine, 'returnedAt'>[]): string | null =>
  lines.reduce<string | null>((latest, l) => (l.returnedAt && (!latest || l.returnedAt > latest) ? l.returnedAt : latest), null);
function MemoOnLead({ row }: { row: ApprovalRow }) {
  const { go } = useNavigation();
  const memo = useQuery(approvalQuery(row.id));
  const lines = memo.data?.approval.lines ?? [];
  const closed = row.status === 'closed';
  const closedAt = lastReturnAt(lines);
  const steps = approvalMemoSteps({
    code: row.id,
    createdAt: row.createdAt,
    lines: { total: row.pieceCount, settled: row.settledCount },
    closedAt: closed ? (closedAt ?? row.createdAt) : null,
  }).map((s) => (s.key === 'approval_closed' ? { ...s, at: closedAt } : s));
  const outcome = outcomeLine(lines);
  return (
    <div className="border-b border-line py-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="quiet" size="sm" className="-ml-3 font-mono" onClick={() => go('approval-memo', { approvalId: row.id })}>
          {row.id}
        </Button>
        <span className="text-sm text-ink-3">Due {journeyDateLabel(row.dueDate)}</span>
        <StatusWords row={row} />
      </div>
      <JourneyTimeline steps={steps} label={`Steps of memo ${row.id}`} />
      {outcome && <p className="mt-2 text-sm font-semibold text-ink-2">{outcome}</p>}
    </div>
  );
}
/**
 * The memos sent on approval for one lead: code (opens the memo), due date, status words, the steps
 * and the outcome counts. Nothing shows while the lead has no memo. `as` picks the drawer section or
 * the card of the convert screen.
 */
export function LeadApprovalsSection({ leadId, as = 'drawer' }: { leadId: string; as?: 'drawer' | 'card' }) {
  const list = useQuery(leadApprovalsQuery(leadId));
  const items = list.data?.items ?? [];
  if (items.length === 0) return null;
  const memos = items.map((row) => <MemoOnLead key={row.id} row={row} />);
  if (as === 'card') {
    return (
      <Card className="mt-5">
        <SectionLabel className="mb-2">On approval</SectionLabel>
        {memos}
      </Card>
    );
  }
  return (
    <DrawerSection title="On approval" defaultOpen>
      {memos}
    </DrawerSection>
  );
}
