import { fmtAuditTime } from '@goldsmith/shared';
import { Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Button, Card, Notice, PageHeader, QueryBoundary } from '../ui';
import { approveEstimateAction, type EstimateRecord, estimateQuery, isOwnPending, mayApprove, OWN_ESTIMATE_LINE, statusWords } from './estimate-queries';
import { EstimateSheet } from './EstimateSheet';
/** One estimate: who it is for, the sheet, and the approval. */
export function EstimateView({ initialEstimateId }: { initialEstimateId?: string }) {
  const { route, go } = useNavigation();
  const { user } = useSession();
  const estimateId = initialEstimateId ?? route.params?.estimateId ?? '';
  const read = useQuery(estimateQuery(estimateId));
  const action = useAction(approveEstimateAction);
  const estimate = read.data?.estimate;
  return (
    <div>
      <PageHeader
        title={estimate ? `Estimate ${estimate.id}` : 'Estimate'}
        subtitle={estimate ? statusWords(estimate.status) : undefined}
        actions={
          <>
            <Button icon={<Printer size={16} />} onClick={() => go('estimate-print', { estimateId })}>
              Print the estimate
            </Button>
            <Button onClick={() => go('estimates')}>All estimates</Button>
          </>
        }
      />
      <QueryBoundary label="estimate" query={read}>
        {estimate && (
          <div className="space-y-5">
            <Card>
              <dl className="grid gap-4 sm:grid-cols-4">
                <Fact label="Customer">
                  {estimate.customer.name}
                  {estimate.customer.phone ? <span className="block font-mono text-sm text-ink-3">{estimate.customer.phone}</span> : null}
                </Fact>
                <Fact label="Made by">
                  {estimate.createdByName}
                  <span className="block text-sm text-ink-3">{fmtAuditTime(Date.parse(estimate.createdAt))}</span>
                </Fact>
                <Fact label="Estimate ID">
                  <span className="font-mono">{estimate.id}</span>
                </Fact>
                <ApprovalFact estimate={estimate} />
              </dl>
              {estimate.stockOut && (
                <p className="mt-3 text-sm text-ink-2">
                  Sold on <span className="font-mono">{estimate.stockOut.id}</span> · tax invoice <span className="font-mono">{estimate.stockOut.invoiceNo}</span>
                </p>
              )}
              {estimate.note && <p className="mt-3 text-sm text-ink-2">{estimate.note}</p>}
            </Card>
            <Card>
              <EstimateSheet estimate={estimate} />
            </Card>
            {mayApprove(estimate, user.name) && (
              <div className="space-y-3">
                <ActionError refusal={action.refusal} maybeNotSaved={action.maybeNotSaved} onRetry={() => void action.retry()} busy={action.busy} />
                <ActionButton variant="primary" size="lg" busy={action.busy} onClick={() => void action.run({ estimateId: estimate.id })}>
                  Approve this estimate
                </ActionButton>
              </div>
            )}
            {isOwnPending(estimate, user.name) && <Notice tone="wait">{OWN_ESTIMATE_LINE}</Notice>}
            {estimate.status === 'approved' && <p className="text-sm text-ink-3">Approved. Finance sells it from Stock-out, with "From an approved estimate".</p>}
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-bold uppercase tracking-[0.1em] text-ink-4">{label}</dt>
      <dd className="mt-0.5 text-[15px] text-ink">{children}</dd>
    </div>
  );
}
/** The approval ID and who approved, once someone has; before that, the wait. */
function ApprovalFact({ estimate }: { estimate: EstimateRecord }) {
  if (!estimate.approval) return <Fact label="Approval ID">Not approved yet</Fact>;
  return (
    <Fact label="Approval ID">
      <span className="font-mono">{estimate.approval.code}</span>
      <span className="block text-sm text-ink-3">
        {estimate.approval.by} · {fmtAuditTime(Date.parse(estimate.approval.at))}
      </span>
    </Fact>
  );
}
