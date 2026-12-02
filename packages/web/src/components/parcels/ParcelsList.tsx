import { Plus } from 'lucide-react';
import { ago, draftAgeLabel, nextAction } from '@goldsmith/shared';
import type { RouteId } from '../../nav';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { Button, Card, PageHeader, QueryBoundary, SectionLabel, StatusChip } from '../ui';
import type { ParcelRow } from './parcel-queries';
/** "Not weighed yet", "7 of 12 tagged · 5 to tag" or "All 12 tagged" (EP-21-S10 AC1). */
export function progressText(p: Pick<ParcelRow, 'stage' | 'tagged' | 'expected'>): string {
  if (p.stage === 1) return 'Not weighed yet';
  if (p.tagged < p.expected) return `${p.tagged} of ${p.expected} tagged · ${p.expected - p.tagged} to tag`;
  return `All ${p.expected} tagged`;
}
/**
 * Where a row opens: weigh at stage 1, tag at stage 2, match at stage 3 or when stopped. The match
 * screen is still the prototype until EP-23 (FU-EP21-07).
 */
export function rowTarget(p: Pick<ParcelRow, 'stage' | 'status'>): RouteId {
  if (p.stage === 1) return 'parcel-arrival';
  if (p.status === 'stopped' || p.stage === 3) return 'parcel-match';
  return 'parcel-tag';
}
/** Parcels in (EP-21-S10): open and stopped parcels, newest arrival first, with stage and next action. */
export function ParcelsList() {
  const { go } = useNavigation();
  const { serverNow } = useSession();
  const list = usePagedQuery({ op: 'listParcels', input: {} });
  const now = serverNow();
  return (
    <div>
      <PageHeader
        title="Parcels in"
        subtitle="Finished work coming back from karigars. Each parcel is weighed, tagged piece by piece, and matched before anything reaches the showcase."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => go('parcel-arrival')}>
            A parcel has arrived
          </Button>
        }
      />
      <QueryBoundary label="parcels" query={pagedBoundaryQuery(list)}>
        <SectionLabel className="mb-3">Open parcels · {list.items.length}</SectionLabel>
        {list.items.length === 0 ? (
          <Card>
            <p className="text-[15px] text-ink-2">No parcel is waiting. When a karigar hands a job over, it appears here.</p>
          </Card>
        ) : (
          <ul className="space-y-3">
            {list.items.map((p) => (
              <li key={p.id}>
                <ParcelCard parcel={p} now={now} onOpen={() => go(rowTarget(p), { parcelId: p.id })} />
              </li>
            ))}
          </ul>
        )}
        {list.hasMore && (
          <Button className="mt-4" disabled={list.loadingMore} onClick={list.loadMore}>
            {list.loadingMore ? 'Loading…' : 'Load more parcels'}
          </Button>
        )}
      </QueryBoundary>
    </div>
  );
}
function ParcelCard({ parcel: p, now, onOpen }: { parcel: ParcelRow; now: number; onOpen: () => void }) {
  const stopped = p.status === 'stopped';
  const draftAge = draftAgeLabel(p.oldestDraftAt === null ? null : Date.parse(p.oldestDraftAt), now);
  const action = nextAction(p.stage, p.status);
  return (
    <Card className={`flex flex-wrap items-center gap-4 border-l-4 ${stopped ? 'border-l-stop' : 'border-l-wait'}`}>
      <div className="min-w-[14rem] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[15px] font-semibold text-ink">{p.id}</span>
          <StatusChip kind="parcel" value={stopped ? 'stopped' : 'open'} />
          {draftAge && <span className="text-sm font-semibold text-wait">{draftAge}</span>}
        </div>
        <p className="mt-1 text-sm text-ink-2">
          {p.karigar.name}
          {p.jobId && <> · job {p.jobId}</>}
          {p.poRef && <> · {p.poRef}</>}
          {p.arrivedAt && <> · arrived {ago(Date.parse(p.arrivedAt), now)}</>}
        </p>
        <p className="mt-0.5 text-sm text-ink-3">{progressText(p)}</p>
      </div>
      <Button variant={stopped ? 'secondary' : 'primary'} onClick={onOpen}>
        {action}
      </Button>
    </Card>
  );
}
