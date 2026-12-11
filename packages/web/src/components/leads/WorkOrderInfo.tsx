import { useNavigation } from '../../shell/navigation';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { shopDateLabel } from '../jobs/job-queries';
import { Button, DrawerSection, StatusChip } from '../ui';
import { JourneyTimeline } from './JourneyTimeline';
import { leadRoutingQuery } from './convert-queries';
import type { RoutingLead, RoutingLine } from './convert-rows';

type MakeRoute = Extract<NonNullable<RoutingLine['route']>, { kind: 'make' }>;
const JOB_CHIPS = ['sent', 'accepted', 'on_bench', 'ready', 'handed_over', 'stopped'] as const;

/** The make lines of a lead: the lines whose route is a work order (job). */
export const workOrdersOf = (lead: Pick<RoutingLead, 'lines'>): { lineNo: number; name: string | null; route: MakeRoute }[] =>
  lead.lines.flatMap((line) => (line.route?.kind === 'make' ? [{ lineNo: line.lineNo, name: line.name, route: line.route }] : []));

/** Every routed line of a lead, work order or stock piece, with its steps. */
export const routedLinesOf = (lead: Pick<RoutingLead, 'lines'>): { lineNo: number; name: string | null; route: NonNullable<RoutingLine['route']> }[] =>
  lead.lines.flatMap((line) => (line.route ? [{ lineNo: line.lineNo, name: line.name, route: line.route }] : []));

/** The tracker lists open jobs only: once the karigar has handed a job over there is nothing to open there. */
export const jobIsOnBoard = (status: string): boolean => status !== 'handed_over';

/**
 * One work order made from a lead: its code, status, karigar, agreed date and gold issued, and
 * "Open job", which opens Karigar jobs on that job. Staff and owner only; no customer or money.
 */
export function WorkOrderInfo({ route, canOpen }: { route: MakeRoute; canOpen: boolean }) {
  const { go } = useNavigation();
  const { job } = route;
  const known = (JOB_CHIPS as readonly string[]).includes(job.status);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-line bg-paper p-3">
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          {known && <StatusChip kind="job" value={job.status as (typeof JOB_CHIPS)[number]} />}
          <span className="font-mono font-semibold text-ink">{job.jobId}</span>
          {job.karigarName ? <span>with {job.karigarName}</span> : null}
        </p>
        {job.title && <p className="text-sm text-ink-2">{job.title}</p>}
        <p className="text-sm text-ink-3">
          {job.agreedDate ? `Agreed ${shopDateLabel(job.agreedDate)}` : 'No date agreed yet'} · <span className="font-mono tabular">{job.goldIssuedG} g</span> gold issued
        </p>
      </div>
      {canOpen && jobIsOnBoard(job.status) && (
        <Button onClick={() => go('job-tracker', { jobId: job.jobId })} aria-label={`Open job ${job.jobId} on the Karigar jobs board`}>
          Show on jobs board
        </Button>
      )}
      <div className="basis-full">
        <JourneyTimeline steps={route.steps} label={`Progress of ${job.jobId}`} />
      </div>
    </div>
  );
}

/**
 * "Progress" in the lead drawer: each routed line with its steps, a work order from sent to sold
 * and a stock piece from linked to sold. Nothing for a lead with no routed line.
 */
export function LeadWorkOrders({ leadId }: { leadId: string }) {
  const { can } = useSession();
  const routing = useQuery(leadRoutingQuery(leadId));
  const lines = routing.data ? routedLinesOf(routing.data.lead) : [];
  if (lines.length === 0) return null;
  return (
    <DrawerSection title="Progress" defaultOpen>
      <ul className="space-y-4">
        {lines.map((l) => (
          <li key={l.lineNo}>
            <p className="mb-1 text-sm font-semibold text-ink">
              Line {l.lineNo + 1}
              {l.name ? ` · ${l.name}` : ''}
            </p>
            {l.route.kind === 'make' ? (
              <WorkOrderInfo route={l.route} canOpen={can('readJobTracker')} />
            ) : (
              <div className="rounded-lg border border-line bg-paper p-3">
                <p className="text-sm text-ink-2">
                  Piece <span className="font-mono font-semibold text-ink">{l.route.piece.tagNo}</span> from stock
                </p>
                <JourneyTimeline steps={l.route.steps} label={`Progress of ${l.route.piece.tagNo}`} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </DrawerSection>
  );
}
