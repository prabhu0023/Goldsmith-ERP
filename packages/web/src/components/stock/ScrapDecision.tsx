import { useAction } from '../../query/use-action';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { poolBalanceQueryWhen } from '../pool/pool-queries';
import { useMetalPoolEnabled } from '../../shell/pricing';
import { ActionError, ActionButton, Button, Card, Notice, PageHeader, QueryBoundary, SectionLabel } from '../ui';
import { ScrapAged } from './ScrapAged';
import {
  decidedLine,
  factsLine,
  ownerDeclineScrapAction,
  ownerScrapAction,
  PENDING_SCRAP_INPUT,
  poolAfterG,
  type ScrapItem,
  scrapAskedLine,
  scrapRequestQuery,
  whyLabel,
} from './scrap-queries';
/**
 * The owner decides on a scrap request (EP-27-S5, S6, S7): mark it scrapped (the gold goes back to
 * the pool) or keep it in stock. Route params: `requestId` opens one request; `pick=aged` opens the
 * pick list of pieces that sit too long (S9); neither shows the pending requests, oldest first.
 * Everything comes from the server; the pool "after" figure is added on integer units.
 */
export function ScrapDecision() {
  const { route } = useNavigation();
  const requestId = route.params?.requestId;
  if (requestId) return <DecideFor key={requestId} requestId={requestId} />;
  if (route.params?.pick === 'aged') return <ScrapAged />;
  return <PendingList />;
}
export function PendingList() {
  const { can } = useSession();
  return (
    <div>
      <PageHeader title="Scrap request" subtitle="Pieces staff asked to melt. Only the owner decides." />
      {can('listPendingScrapRequests') ? (
        <Pending />
      ) : (
        <Card>
          <p className="text-[15px] text-ink-2">Only the owner sees the scrap requests waiting for him. Open a piece in Showroom stock to see its request.</p>
        </Card>
      )}
    </div>
  );
}
function Pending() {
  const { go } = useNavigation();
  const list = usePagedQuery({ op: 'listPendingScrapRequests', input: PENDING_SCRAP_INPUT });
  return (
    <QueryBoundary label="scrap requests" query={pagedBoundaryQuery(list)}>
      <Card>
        {list.items.length === 0 ? (
          <p className="text-[15px] text-ink-2">Nothing is waiting. No scrap request is open.</p>
        ) : (
          <ul className="space-y-3">
            {list.items.map((r) => (
              <li key={r.requestId} className="flex flex-wrap items-center gap-3">
                <span className="min-w-[14rem] flex-1 text-[15px] text-ink">
                  <span className="font-mono font-semibold">{r.tagNo}</span> · {r.pieceName}
                  <span className="block text-sm text-ink-3">asked by {r.requestedBy?.name ?? 'staff'}</span>
                </span>
                <Button variant="primary" onClick={() => go('scrap-decision', { requestId: r.requestId })}>
                  Open
                </Button>
              </li>
            ))}
          </ul>
        )}
        {list.hasMore && (
          <div className="mt-3">
            <Button onClick={list.loadMore} disabled={list.loadingMore}>
              Show more
            </Button>
          </div>
        )}
      </Card>
    </QueryBoundary>
  );
}
/** One request and the pool it would change; both reads have their own boundary. With the metal pool off only the request is read. */
export function DecideFor({ requestId }: { requestId: string }) {
  const { go } = useNavigation();
  const read = useQuery(scrapRequestQuery(requestId));
  const metalPool = useMetalPoolEnabled();
  const pool = useQuery(poolBalanceQueryWhen(metalPool));
  const request = read.data?.request;
  return (
    <div>
      <PageHeader title="Scrap request" actions={<Button onClick={() => go('stock')}>Back to showroom stock</Button>} />
      <QueryBoundary label="scrap request" query={read}>
        {request && !metalPool && <Decide request={request} poolNow={null} />}
        {request && metalPool && (
          <QueryBoundary label="metal pool" query={pool}>
            {pool.data && <Decide request={request} poolNow={{ balanceG: pool.data.balanceG, balanceUnits: pool.data.balanceUnits }} />}
          </QueryBoundary>
        )}
      </QueryBoundary>
    </div>
  );
}
/** The facts, the reason, what each choice does, and the owner's two buttons. */
export function Decide({ request, poolNow }: { request: ScrapItem; poolNow: { balanceG: string; balanceUnits: number } | null }) {
  const { go } = useNavigation();
  const { can, serverNow } = useSession();
  const scrap = useAction(ownerScrapAction);
  const decline = useAction(ownerDeclineScrapAction);
  const owner = can('ownerScrap') && can('ownerDeclineScrap');
  const pending = request.status === 'pending';
  const after = poolNow ? poolAfterG(poolNow.balanceUnits, request.pureGoldG) : null;
  const busy = scrap.busy || decline.busy;
  const decide = async (run: () => Promise<{ ok: boolean }>) => {
    const answer = await run();
    if (answer.ok) go('stock');
  };
  return (
    <div className="max-w-4xl space-y-5">
      <p className="text-[15px] text-ink-2">{scrapAskedLine(request, serverNow())}</p>
      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <Card>
          <h2 className="text-lg font-semibold text-ink">{request.pieceName}</h2>
          <p className="text-sm text-ink-3">
            <span className="font-mono">{factsLine(request)}</span>
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-ink-3">On the scale</dt>
              <dd className="font-mono text-[15px] tabular text-ink">{request.grossG} g</dd>
            </div>
            <div>
              <dt className="text-ink-3">Stones, pearls, lac</dt>
              <dd className="font-mono text-[15px] tabular text-ink">{request.stoneG} g</dd>
            </div>
          </dl>
          <div className="mt-4 rounded-xl bg-gold-soft p-4">
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-gold-ink">Pure gold in this piece</p>
            <p className="mt-1 font-mono text-[26px] font-semibold tabular text-ink">{request.pureGoldG} g</p>
          </div>
        </Card>
        <Card>
          <SectionLabel className="mb-2">{whyLabel(request)}</SectionLabel>
          <p className="text-[15px] text-ink">“{request.reason}”</p>
          <p className="mt-1 text-sm text-ink-3">asked by {request.requestedBy?.name ?? 'staff'}</p>
          {pending && (
            <>
            <SectionLabel className="mb-2 mt-5">If you mark it scrap</SectionLabel>
            {poolNow ? (
              <p className="text-sm text-ink-2">
                The piece closes for good. Its {request.pureGoldG} g of pure gold goes into the metal pool, which then holds{' '}
                <span className="font-mono tabular">{after ?? 'more'} g</span> (now <span className="font-mono tabular">{poolNow.balanceG} g</span>). The stones ({request.stoneG} g) are
                recorded on the scrapped piece and do not join the pool.
              </p>
            ) : (
              <p className="text-sm text-ink-2">The piece closes for good and leaves the showroom stock.</p>
            )}
            <SectionLabel className="mb-2 mt-5">If you decline</SectionLabel>
            <p className="text-sm text-ink-2">The piece goes back on the floor and can be sold.</p>
            </>
          )}
          {!pending && (
            <div className="mt-4">
              <Notice tone="wait">{decidedLine(request.status)}</Notice>
            </div>
          )}
          {pending && !owner && (
            <div className="mt-4">
              <Notice tone="wait">Only the owner can mark a piece as scrap.</Notice>
            </div>
          )}
          <div className="mt-4 space-y-2">
            <ActionError refusal={scrap.refusal} maybeNotSaved={scrap.maybeNotSaved} onRetry={() => void decide(scrap.retry)} busy={scrap.busy} />
            <ActionError refusal={decline.refusal} maybeNotSaved={decline.maybeNotSaved} onRetry={() => void decide(decline.retry)} busy={decline.busy} />
          </div>
          {pending && owner && (
            <div className="mt-5 flex flex-wrap gap-3">
              <ActionButton variant="primary" size="lg" busy={scrap.busy} disabled={busy} onClick={() => void decide(() => scrap.run({ requestId: request.requestId }))}>
                Mark it scrapped
              </ActionButton>
              <ActionButton size="lg" busy={decline.busy} disabled={busy} onClick={() => void decide(() => decline.run({ requestId: request.requestId }))}>
                Decline, keep it in stock
              </ActionButton>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
