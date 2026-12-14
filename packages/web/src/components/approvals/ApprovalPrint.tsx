import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { Button, Card, PageHeader, QueryBoundary } from '../ui';
import { startPrint, windowEnv } from '../stock/print/useTagPrint';
import { approvalQuery } from './approval-queries';
import { MemoPage, type MemoPaper, MemoPrintSheet } from './MemoSheet';
const PAPERS: MemoPaper[] = ['A4', 'A5'];
/**
 * The memo to print: a preview on screen and a Print button with an A4 / A5 choice. It reads the
 * memo and prints it; it never calls an action. A reprint is this same page, opened any time.
 */
export function ApprovalPrint({ initialApprovalId }: { initialApprovalId?: string }) {
  const { route, go } = useNavigation();
  const approvalId = initialApprovalId ?? route.params?.approvalId ?? '';
  const read = useQuery(approvalQuery(approvalId));
  const [paper, setPaper] = useState<MemoPaper>('A4');
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (printing) startPrint(windowEnv(), () => setPrinting(false));
  }, [printing]);
  const memo = read.data?.approval;
  return (
    <div>
      <PageHeader
        title={memo ? `Print memo ${memo.id}` : 'Print the memo'}
        subtitle="Check the memo, pick the paper, then print. Give the printout to the customer with the pieces."
        actions={
          <>
            <Button onClick={() => go('approval-memo', { approvalId })}>Back to the memo</Button>
            <Button variant="primary" icon={<Printer size={16} />} disabled={!memo || printing} onClick={() => setPrinting(true)}>
              Print
            </Button>
          </>
        }
      />
      <fieldset className="m-0 mb-4 flex gap-2 border-0 p-0" aria-label="Paper size">
        {PAPERS.map((p) => (
          <Button key={p} size="sm" variant={paper === p ? 'primary' : 'secondary'} aria-pressed={paper === p} onClick={() => setPaper(p)}>
            {p}
          </Button>
        ))}
      </fieldset>
      <QueryBoundary label="memo" query={read}>
        {memo && (
          <Card padded={false} className="max-w-3xl overflow-hidden">
            <MemoPage memo={memo} />
          </Card>
        )}
      </QueryBoundary>
      {memo && printing && <MemoPrintSheet memo={memo} paper={paper} />}
    </div>
  );
}
