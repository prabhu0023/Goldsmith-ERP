import { journeyDateLabel, shopDate } from '@goldsmith/shared';
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { type MemoPaper, memoPrintCss } from '../approvals/MemoSheet';
import { startPrint, windowEnv } from '../stock/print/useTagPrint';
import { Button, Card, PageHeader, QueryBoundary } from '../ui';
import { type EstimateRecord, estimateQuery } from './estimate-queries';
import { EstimateTable, EstimateTotals } from './EstimateSheet';
const PAPERS: MemoPaper[] = ['A4', 'A5'];
/**
 * The estimate as a page: shop, title, the estimate and approval IDs, who and when, the sheet with
 * its totals and the two signature lines. Money is plain two-decimal numbers, the unit named in the
 * column hint.
 */
export function EstimatePage({ estimate, shopName }: { estimate: EstimateRecord; shopName: string }) {
  return (
    <article className="bg-white p-6 text-[13px] leading-relaxed text-black">
      <header className="mb-4 text-center">
        <p className="text-lg font-bold">{shopName}</p>
      </header>
      <h2 className="mb-3 text-center text-base font-bold uppercase tracking-wide">Touch estimate</h2>
      <dl className="mb-4 grid grid-cols-2 gap-x-6 gap-y-1">
        <div>
          <dt className="inline font-semibold">Estimate: </dt>
          <dd className="inline font-mono">{estimate.id}</dd>
        </div>
        <div>
          <dt className="inline font-semibold">Date: </dt>
          <dd className="inline">{journeyDateLabel(shopDate(Date.parse(estimate.createdAt)))}</dd>
        </div>
        <div>
          <dt className="inline font-semibold">Customer: </dt>
          <dd className="inline">{estimate.customer.name}</dd>
        </div>
        {estimate.customer.phone && (
          <div>
            <dt className="inline font-semibold">Phone: </dt>
            <dd className="inline font-mono">{estimate.customer.phone}</dd>
          </div>
        )}
        {estimate.approval && (
          <div>
            <dt className="inline font-semibold">Approval: </dt>
            <dd className="inline font-mono">{estimate.approval.code}</dd>
          </div>
        )}
      </dl>
      <EstimateTable estimate={estimate} print />
      <EstimateTotals estimate={estimate} print />
      {estimate.note && <p className="mb-4">{estimate.note}</p>}
      <div className="mt-10 grid grid-cols-2 gap-10">
        <div className="border-t border-black pt-1">Customer signature</div>
        <div className="border-t border-black pt-1">
          Made by (staff)
          <span className="block">{estimate.createdByName}</span>
        </div>
      </div>
    </article>
  );
}
/**
 * The page, attached to the document body so the print rule can hide everything else. Mount it
 * only while printing: its @page rule would otherwise reach other printing.
 */
export function EstimatePrintSheet({ estimate, shopName, paper }: { estimate: EstimateRecord; shopName: string; paper: MemoPaper }) {
  const sheet = (
    <div className="memo-print-root" aria-hidden="true">
      <style>{memoPrintCss(paper)}</style>
      <EstimatePage estimate={estimate} shopName={shopName} />
    </div>
  );
  return typeof document === 'undefined' ? sheet : createPortal(sheet, document.body);
}
/**
 * The estimate to print: a preview on screen and a Print button with an A4 / A5 choice. It reads the
 * estimate and prints it; it never calls an action. A reprint is this same page, opened any time.
 */
export function EstimatePrint({ initialEstimateId }: { initialEstimateId?: string }) {
  const { route, go } = useNavigation();
  const { shopName } = useSession();
  const estimateId = initialEstimateId ?? route.params?.estimateId ?? '';
  const read = useQuery(estimateQuery(estimateId));
  const [paper, setPaper] = useState<MemoPaper>('A4');
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (printing) startPrint(windowEnv(), () => setPrinting(false));
  }, [printing]);
  const estimate = read.data?.estimate;
  return (
    <div>
      <PageHeader
        title={estimate ? `Print estimate ${estimate.id}` : 'Print the estimate'}
        subtitle="Check the sheet, pick the paper, then print."
        actions={
          <>
            <Button onClick={() => go('estimate-view', { estimateId })}>Back to the estimate</Button>
            <Button variant="primary" icon={<Printer size={16} />} disabled={!estimate || printing} onClick={() => setPrinting(true)}>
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
      <QueryBoundary label="estimate" query={read}>
        {estimate && (
          <Card padded={false} className="max-w-4xl overflow-hidden">
            <EstimatePage estimate={estimate} shopName={shopName} />
          </Card>
        )}
      </QueryBoundary>
      {estimate && printing && <EstimatePrintSheet estimate={estimate} shopName={shopName} paper={paper} />}
    </div>
  );
}
