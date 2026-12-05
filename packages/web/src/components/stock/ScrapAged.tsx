import { useState } from 'react';
import { useAction } from '../../query/use-action';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ActionButton, Button, Card, Field, Notice, PageHeader, QueryBoundary, Textarea } from '../ui';
import { AGED_PIECES_INPUT, type AgedItem, agedLine, type PickFailure, requestEach, requestScrapAction } from './scrap-queries';
/**
 * The pick list (EP-27-S9): the owner picks pieces that sit too long, types one reason and sends one
 * scrap request per piece, in list order. A refused piece is listed by tag with the server's
 * sentence and the other requests stay created. When all are created, the owner lands on the first
 * request to decide it.
 */
export function ScrapAged() {
  const { can } = useSession();
  return (
    <div>
      <PageHeader title="Pieces sitting too long" subtitle="Pick the pieces to ask to scrap. Each one becomes a request you decide on." />
      {can('listAgedPieces') ? (
        <PickList />
      ) : (
        <Card>
          <p className="text-[15px] text-ink-2">Only the owner can see the pieces sitting too long.</p>
        </Card>
      )}
    </div>
  );
}
function PickList() {
  const { go } = useNavigation();
  const list = usePagedQuery({ op: 'listAgedPieces', input: AGED_PIECES_INPUT });
  const request = useAction(requestScrapAction);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [reason, setReason] = useState('');
  const [failures, setFailures] = useState<readonly PickFailure[]>([]);
  const [firstCreated, setFirstCreated] = useState<string | null>(null);
  const toggle = (tagNo: string) => setPicked((p) => (p.includes(tagNo) ? p.filter((t) => t !== tagNo) : [...p, tagNo]));
  const send = async () => {
    // The list order, not the order of the clicks.
    const order = list.items.filter((p) => picked.includes(p.tagNo)).map((p) => p.tagNo);
    const { firstCreated: first, failures: failed } = await requestEach(order, reason, request.run);
    setFailures(failed);
    setFirstCreated(first);
    setPicked(failed.map((f) => f.tagNo));
    if (first && failed.length === 0) go('scrap-decision', { requestId: first });
  };
  return (
    <QueryBoundary label="pieces sitting too long" query={pagedBoundaryQuery(list)}>
      <PickForm
        list={list.items}
        picked={picked}
        reason={reason}
        failures={failures}
        firstCreated={firstCreated}
        busy={request.busy}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        onToggle={toggle}
        onReason={setReason}
        onSend={() => void send()}
        onMore={list.loadMore}
        onOpenFirst={() => firstCreated && go('scrap-decision', { requestId: firstCreated })}
      />
    </QueryBoundary>
  );
}
export function PickForm({
  list,
  picked,
  reason,
  failures,
  firstCreated,
  busy,
  hasMore,
  loadingMore,
  onToggle,
  onReason,
  onSend,
  onMore,
  onOpenFirst,
}: {
  list: readonly AgedItem[];
  picked: readonly string[];
  reason: string;
  failures: readonly PickFailure[];
  firstCreated: string | null;
  busy?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onToggle: (tagNo: string) => void;
  onReason: (text: string) => void;
  onSend: () => void;
  onMore?: () => void;
  onOpenFirst?: () => void;
}) {
  if (list.length === 0 && failures.length === 0) {
    return (
      <Card>
        <p className="text-[15px] text-ink-2">Nothing is sitting too long. No piece is older than your limit.</p>
      </Card>
    );
  }
  return (
    <Card className="max-w-3xl">
      <ul className="space-y-2">
        {list.map((p) => (
          <li key={p.tagNo}>
            <label className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
              <input type="checkbox" checked={picked.includes(p.tagNo)} onChange={() => onToggle(p.tagNo)} className="size-5" />
              <span>{agedLine(p)}</span>
            </label>
          </li>
        ))}
      </ul>
      {hasMore && (
        <div className="mt-3">
          <Button onClick={onMore} disabled={loadingMore}>
            Show more
          </Button>
        </div>
      )}
      <div className="mt-4">
        <Field label="Why scrap them">
          <Textarea value={reason} onChange={(e) => onReason(e.target.value)} placeholder="Unsold for months. Melt and remake in a lighter style." />
        </Field>
      </div>
      {failures.length > 0 && (
        <div className="mt-4 space-y-2">
          <Notice tone="stop">{firstCreated ? 'These pieces were not sent. The other requests are created.' : 'These pieces were not sent.'}</Notice>
          <ul className="space-y-1 text-sm font-semibold text-stop">
            {failures.map((f) => (
              <li key={f.tagNo}>
                {f.tagNo}: {f.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <ActionButton variant="primary" size="lg" busy={busy} disabled={picked.length === 0} onClick={onSend}>
          Ask to scrap {picked.length === 1 ? 'this piece' : 'these pieces'}
        </ActionButton>
        {firstCreated && failures.length > 0 && (
          <Button size="lg" onClick={onOpenFirst}>
            Open the first request
          </Button>
        )}
      </div>
    </Card>
  );
}
