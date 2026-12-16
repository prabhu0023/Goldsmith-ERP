import { APPROVAL_MESSAGES, fmtAuditTime, PIECE_MESSAGES } from '@goldsmith/shared';
import { type ReactNode, useState } from 'react';
import type { ActionSnapshot } from '../../query/action-controller';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { shareParams } from '../marketing/catalogue-queries';
import { ProblemBanner } from '../problems/ProblemBanner';
import { StopTheLine } from '../problems/StopTheLine';
import { ActionButton, ActionError, Button, DetailDrawer, DrawerSection, Field, Modal, Notice, QueryBoundary, StatusChip, Textarea } from '../ui';
import { decidedWhen, type EditHistoryPage, historyLine, type OpenEdit, openLine, pieceEditHistoryQuery } from './edit-queries';
import { PrintTagButton } from './print/PrintTagButton';
import { requestScrapAction } from './scrap-queries';
import { daysText, JUST_NOW_MS, linksById, photoLinksQuery, pieceQuery, stateWord, type PieceFacts } from './stock-queries';
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-ink-3">{label}</dt>
      <dd className="text-[15px] font-medium text-ink">{children}</dd>
    </div>
  );
}
/** The chip at the top of the drawer: "In showcase · 13 days old", "Billed · locked", or the state word. */
export function headerWord(p: Pick<PieceFacts, 'status' | 'daysInStock'>): string {
  if (p.status === 'in_stock') return p.daysInStock === null ? stateWord(p.status) : `${stateWord(p.status)} · ${daysText(p.daysInStock)} old`;
  if (p.status === 'billed') return 'Billed · locked';
  return stateWord(p.status);
}
/**
 * The line under the piece name: the collection, else the style, else the kind, then the size. A piece
 * with a sub-type shows its kind and sub-type instead, after the collection or style when it has one.
 */
export function drawerSubtitle(p: Pick<PieceFacts, 'collection' | 'style' | 'kind' | 'subType' | 'size'>): string | undefined {
  const lead = p.subType ? [p.collection || p.style, p.kind, p.subType] : [p.collection || p.style || p.kind];
  return [...lead, p.size].filter(Boolean).join(' · ') || undefined;
}
/** "In set SET-001 · Bridal necklace" (or "In sold set …" once the set is sold): the set the drawer's piece belongs to. */
export const drawerSetLine = (set: { id: string; name: string; status: 'open' | 'sold' }): string =>
  `In ${set.status === 'sold' ? 'sold ' : ''}set ${set.id} · ${set.name}`;
/** "Sold by Deepak Rao just now" within a minute of the sale (server time), else with the shop time. */
export function soldLine(p: Pick<PieceFacts, 'soldBy' | 'soldAt'>, serverNow: number): string | null {
  if (p.soldAt === null) return null;
  const who = p.soldBy ? `Sold by ${p.soldBy}` : 'Sold';
  const at = Date.parse(p.soldAt);
  return serverNow - at < JUST_NOW_MS ? `${who} just now` : `${who} on ${fmtAuditTime(at)}`;
}
/**
 * The piece drawer (EP-22-S5, S7 AC2, S8; EP-26-S4 AC4, S10 AC2; EP-27-S2), read from the server by tag: the
 * pure gold first, the facts, the edit and state history, and the photos. "Edit tag" opens
 * `edit-propose` (EP-25-S2). "Add to a sale" is shown for an in-stock piece and opens the stock-out
 * screen with the tag on the list; a billed piece shows "Billed · locked" and its tax invoice
 * number. "Ask to scrap" opens a dialog for an in-stock piece (staff and owner); a piece parked with the owner
 * shows who asked. "Share" is shown for an in-stock piece to staff and owner and opens `catalogue` (EP-34-S13) with
 * the tag and `mode: 'one'`: a one-piece showcase with "To one person" selected.
 * "Print tag" opens the browser print dialog for this piece's label.
 */
export function PieceDrawer({ tagNo, onClose }: { tagNo: string; onClose: () => void }) {
  const read = useQuery(pieceQuery(tagNo));
  const piece = read.data?.piece;
  return (
    <DetailDrawer
      open
      onClose={onClose}
      title={piece?.name ?? tagNo}
      subtitle={piece ? drawerSubtitle(piece) : undefined}
      hero={
        piece
          ? {
              label: 'Pure gold in this piece',
              value: <span className="font-mono text-[26px] font-semibold tabular text-ink">{piece.pureGoldG} g</span>,
              note: `${piece.grossG} g on the scale, minus ${piece.stoneG} g of stones, pearls and lac${piece.waxG !== null ? ' and wax' : ''}`,
            }
          : undefined
      }
    >
      <QueryBoundary label="piece" query={read}>
        {piece && <PieceBody piece={piece} />}
      </QueryBoundary>
    </DetailDrawer>
  );
}
function PieceBody({ piece }: { piece: PieceFacts }) {
  const { serverNow, role, can } = useSession();
  const { go } = useNavigation();
  const [asking, setAsking] = useState(false);
  const sold = soldLine(piece, serverNow());
  const edits = useQuery(pieceEditHistoryQuery(piece.tagNo));
  const count = edits.data?.items.length;
  // A billed or scrapped piece is closed and cannot be stopped (EP-24-S7 AC4); one out on approval comes back first.
  const canStop = role !== 'karigar' && piece.status !== 'billed' && piece.status !== 'scrapped' && piece.status !== 'on_approval';
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <StatusChip kind="piece" value={piece.status} label={headerWord(piece)} />
        {role !== 'karigar' && <PrintTagButton tagNos={[piece.tagNo]} label="Print tag" size="sm" />}
        {piece.status === 'in_stock' && (
          <Button variant="primary" size="sm" onClick={() => go('stock-out', { pieceId: piece.tagNo })}>
            Add to a sale
          </Button>
        )}
        {piece.status === 'in_stock' && can('sendShowcase') && (
          <Button size="sm" onClick={() => go('catalogue', shareParams(piece.tagNo))}>
            Share
          </Button>
        )}
        {piece.status === 'in_stock' && can('requestScrap') && <Button onClick={() => setAsking(true)}>Ask to scrap</Button>}
      </div>
      {asking && <AskScrapDialog piece={piece} onClose={() => setAsking(false)} />}
      <div className="mb-4 space-y-2">
        {piece.status === 'billed' && (
          <Notice tone="wait">
            {sold && <>{sold}. Sale date {fmtAuditTime(piece.soldAt ?? '')}. </>}
            {piece.stockOut && <>Tax invoice {piece.stockOut.invoiceNo}. </>}Its weights are locked.
          </Notice>
        )}
        {piece.status === 'on_approval' && <Notice tone="wait">{APPROVAL_MESSAGES.weightsLocked(piece.tagNo)}</Notice>}
        {piece.set && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
            <span>{drawerSetLine(piece.set)}</span>
            {can('readSet') && (
              <Button variant="quiet" size="sm" aria-label={`Open set ${piece.set.id}`} onClick={() => go('sets', { setId: piece.set?.id ?? '' })}>
                Open the set
              </Button>
            )}
          </p>
        )}
        {piece.status === 'stopped' && <Notice tone="stop">{PIECE_MESSAGES.stopped}</Notice>}
        {piece.status === 'scrapped' && <Notice tone="stop">{piece.tagNo} is scrapped. Its weights are locked.</Notice>}
        {piece.status === 'with_owner' && piece.scrapRequest && <ScrapWaiting request={piece.scrapRequest} />}
        <ProblemBanner targetKind="piece" targetId={piece.tagNo} />
        {canStop && <StopTheLine targetKind="piece" targetId={piece.tagNo} />}
      </div>
      {piece.status === 'in_stock' && <EditTag tagNo={piece.tagNo} open={edits.data?.open ?? null} />}
      <DrawerSection title="The facts" defaultOpen>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Fact label="Tag">
            <span className="font-mono">{piece.tagNo}</span>
          </Fact>
          <Fact label="BIS hallmark">
            <span className="font-mono">{piece.huid || 'not entered'}</span>
          </Fact>
          <Fact label="Purity">{piece.purity ?? 'not recorded'}</Fact>
          <Fact label="Made by">{piece.madeBy ? `${piece.madeBy.name} (${piece.madeBy.id})` : 'not recorded'}</Fact>
          <Fact label="Came in with">
            <span className="font-mono">{piece.parcelId ?? 'not recorded'}</span>
          </Fact>
          <Fact label="Days in stock">{piece.daysInStock === null ? 'not in stock yet' : daysText(piece.daysInStock)}</Fact>
          <Fact label="Reordered before">
            {piece.reorderCount === null ? 'no design recorded' : `${piece.reorderCount} ${piece.reorderCount === 1 ? 'time' : 'times'}`}
          </Fact>
        </dl>
      </DrawerSection>
      <DrawerSection title="Weight breakdown" defaultOpen>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Fact label="On the scale">
            <span className="font-mono tabular">{piece.grossG} g</span>
          </Fact>
          <Fact label={piece.stones.length > 0 || piece.waxG !== null ? 'Stone weight (total of the slip)' : 'Stones, pearls, lac'}>
            <span className="font-mono tabular">{piece.stoneG} g</span>
          </Fact>
          <Fact label="Pure gold">
            <span className="font-mono tabular">{piece.pureGoldG} g</span>
          </Fact>
        </dl>
        {(piece.stones.length > 0 || piece.waxG !== null) && (
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-3 sm:grid-cols-3" aria-label="Stones on this piece">
            {piece.stones.map((s) => (
              <Fact key={s.typeId} label={s.type}>
                <span className="font-mono tabular">{s.weightG} g</span>
              </Fact>
            ))}
            {piece.waxG !== null && (
              <Fact label="Wax">
                <span className="font-mono tabular">{piece.waxG} g</span>
              </Fact>
            )}
          </dl>
        )}
      </DrawerSection>
      <DrawerSection title={count === undefined ? 'Edit history' : `Edit history · ${count} ${count === 1 ? 'entry' : 'entries'}`}>
        <QueryBoundary label="edit history" query={edits}>
          {edits.data && <EditHistory page={edits.data} />}
        </QueryBoundary>
      </DrawerSection>
      <DrawerSection title={`State history · ${piece.history.length} ${piece.history.length === 1 ? 'move' : 'moves'}`}>
        <StateHistory history={piece.history} />
      </DrawerSection>
      <DrawerSection title="Description and photos">
        <Photos piece={piece} />
        <p>{piece.note || 'No description added.'}</p>
      </DrawerSection>
    </>
  );
}
/** "Rajesh Verma asked to scrap this piece. Waiting for the owner. It cannot be sold meanwhile." (EP-27-S2 AC2). */
export const scrapWaitingLine = (requestedBy: string): string => `${requestedBy} asked to scrap this piece. Waiting for the owner. It cannot be sold meanwhile.`;
/** The notice on a piece parked with the owner; the owner may open the request from here. */
function ScrapWaiting({ request }: { request: NonNullable<PieceFacts['scrapRequest']> }) {
  const { go } = useNavigation();
  const { can } = useSession();
  return (
    <Notice tone="wait">
      {scrapWaitingLine(request.requestedBy)}
      {can('ownerScrap') && (
        <>
          {' '}
          <button type="button" className="font-bold underline" onClick={() => go('scrap-decision', { requestId: request.id })}>
            Decide on the scrap request
          </button>
        </>
      )}
    </Notice>
  );
}
/** "Ask to scrap" for an in-stock piece (EP-27-S2): the typed reason goes to the owner; the server's refusal stays beside the button. */
export function AskScrapDialog({ piece, onClose }: { piece: Pick<PieceFacts, 'tagNo' | 'name' | 'pureGoldG'>; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const request = useAction(requestScrapAction);
  const send = async () => {
    const answer = await request.run({ tagNo: piece.tagNo, reason });
    if (answer.ok) onClose();
  };
  return (
    <AskScrapForm
      piece={piece}
      reason={reason}
      onReason={setReason}
      refusal={request.refusal}
      maybeNotSaved={request.maybeNotSaved}
      busy={request.busy}
      onSend={() => void send()}
      onRetry={() => void request.retry().then((a) => a.ok && onClose())}
      onCancel={onClose}
    />
  );
}
export function AskScrapForm({
  piece,
  reason,
  onReason,
  refusal,
  maybeNotSaved,
  busy,
  onSend,
  onRetry,
  onCancel,
}: {
  piece: Pick<PieceFacts, 'tagNo' | 'name' | 'pureGoldG'>;
  reason: string;
  onReason: (text: string) => void;
  refusal: ActionSnapshot['refusal'];
  maybeNotSaved?: boolean;
  busy?: boolean;
  onSend: () => void;
  onRetry?: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open
      onClose={onCancel}
      title="Ask to scrap this piece"
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <ActionButton variant="primary" busy={busy} onClick={onSend}>
            Send to the owner
          </ActionButton>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[15px] text-ink">
          {piece.name} <span className="font-mono">{piece.tagNo}</span> comes off the floor while the owner decides.
        </p>
        <p className="text-sm text-ink-2">
          Pure gold in this piece <span className="font-mono tabular">{piece.pureGoldG} g</span>
        </p>
        <Field label="Why scrap it">
          <Textarea value={reason} onChange={(e) => onReason(e.target.value)} placeholder="Unsold for 108 days. Melt and remake in a lighter style." />
        </Field>
        <ActionError refusal={refusal} maybeNotSaved={maybeNotSaved} onRetry={onRetry} busy={busy} />
      </div>
    </Modal>
  );
}
/**
 * "Edit tag" for an in-stock piece (EP-25-S2 AC5, S12 AC3): disabled while a proposal waits for the
 * owner; the owner may open that proposal from here.
 */
function EditTag({ tagNo, open }: { tagNo: string; open: OpenEdit | null }) {
  const { go } = useNavigation();
  const { can } = useSession();
  if (!can('proposeEdit')) return null;
  return (
    <div className="mb-4 space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={open !== null} onClick={() => go('edit-propose', { pieceId: tagNo })}>
          Edit tag
        </Button>
        {open && <span className="text-sm font-medium text-ink-2">An edit is already waiting for the owner</span>}
      </div>
      <p className="text-sm text-ink-3">Editing a tag needs the owner's WhatsApp code.</p>
      {open && (
        <Notice tone="wait">
          Waiting for the owner · {openLine(open, tagNo)}
          {can('listEditProposals') && (
            <>
              {' '}
              <button type="button" className="font-bold underline" onClick={() => go('edit-apply', { editId: open.editId })}>
                Open it
              </button>
            </>
          )}
        </Notice>
      )}
    </div>
  );
}
/** Decided edits, newest first (EP-25-S13): old and new value, who asked, the decision and when. */
export function EditHistory({ page }: { page: Pick<EditHistoryPage, 'items'> }) {
  if (page.items.length === 0) return <p>No edits. The weights are as tagged.</p>;
  return (
    <ul className="space-y-3">
      {page.items.map((e) => (
        <li key={e.editId}>
          <p className="font-semibold text-ink">{historyLine(e)}</p>
          <p className="text-ink-3">{[e.editId, decidedWhen(e), e.refuseReason].filter(Boolean).join(' · ')}</p>
        </li>
      ))}
    </ul>
  );
}
/** State moves, oldest first. */
export function StateHistory({ history }: { history: PieceFacts['history'] }) {
  if (history.length === 0) return <p>No state moves recorded.</p>;
  return (
    <ul className="space-y-2">
      {history.map((h) => (
        <li key={`${h.at}|${h.from}|${h.to}`}>
          <p className="font-semibold text-ink">
            {stateWord(h.from)} → {stateWord(h.to)}
          </p>
          <p className="text-ink-3">{[h.by, fmtAuditTime(h.at), h.reason].filter(Boolean).join(' · ')}</p>
        </li>
      ))}
    </ul>
  );
}
/** The photos, through signed links (EP-09-S5); none shown while the links are not in. */
function Photos({ piece }: { piece: PieceFacts }) {
  const links = useQuery(photoLinksQuery(piece.photoFileIds, 'display'));
  const urls = linksById(links.data);
  const shown = piece.photoFileIds.flatMap((id) => {
    const url = urls.get(id);
    return url ? [{ id, url }] : [];
  });
  if (shown.length === 0) return null;
  return (
    <ul className="mb-3 grid grid-cols-3 gap-2">
      {shown.map((p, i) => (
        <li key={p.id}>
          <img src={p.url} alt={`${piece.name}, ${i + 1} of ${shown.length}`} className="aspect-square w-full rounded-lg object-cover" />
        </li>
      ))}
    </ul>
  );
}
