import { fmtAuditTime, PIECE_MESSAGES } from '@goldsmith/shared';
import type { EditableField } from '@goldsmith/shared';
import type { ReactNode } from 'react';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ProblemBanner } from '../problems/ProblemBanner';
import { StopTheLine } from '../problems/StopTheLine';
import { Button, DetailDrawer, DrawerSection, Notice, QueryBoundary, StatusChip } from '../ui';
import { fieldWords, isWeightField } from './edit-words';
import { daysText, JUST_NOW_MS, linksById, photoLinksQuery, pieceQuery, stateWord, type PieceFacts } from './stock-queries';
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-ink-3">{label}</dt>
      <dd className="text-[15px] font-medium text-ink">{children}</dd>
    </div>
  );
}
/** "weight on the scale" for a known field, else the field's own name. */
const wordsFor = (field: string): string => fieldWords[field as EditableField] ?? field;
/** An edit's value as the server sent it: grams already to four decimals for a weight. */
const editValue = (field: string, v: string): string => (isWeightField(field) ? `${v} g` : v || 'empty');
/** The chip at the top of the drawer: "In showcase · 13 days old", "Billed · locked", or the state word. */
export function headerWord(p: Pick<PieceFacts, 'status' | 'daysInStock'>): string {
  if (p.status === 'in_stock') return p.daysInStock === null ? stateWord(p.status) : `${stateWord(p.status)} · ${daysText(p.daysInStock)} old`;
  if (p.status === 'billed') return 'Billed · locked';
  return stateWord(p.status);
}
/** "Sold by Deepak Rao just now" within a minute of the sale (server time), else with the shop time. */
export function soldLine(p: Pick<PieceFacts, 'soldBy' | 'soldAt'>, serverNow: number): string | null {
  if (p.soldAt === null) return null;
  const who = p.soldBy ? `Sold by ${p.soldBy}` : 'Sold';
  const at = Date.parse(p.soldAt);
  return serverNow - at < JUST_NOW_MS ? `${who} just now` : `${who} on ${fmtAuditTime(at)}`;
}
/**
 * The piece drawer (EP-22-S5, S7 AC2, S8; EP-26-S4 AC4, S10 AC2), read from the server by tag: the
 * pure gold first, the facts, the edit and state history, and the photos. "Add to a sale" is
 * shown for an in-stock piece and opens the stock-out screen with the tag on the list; a billed
 * piece shows "Billed · locked" and its tax invoice number. "Edit tag" and "Share" open flows of
 * EP-25 and EP-34 and are not shown until those ship.
 */
export function PieceDrawer({ tagNo, onClose }: { tagNo: string; onClose: () => void }) {
  const read = useQuery(pieceQuery(tagNo));
  const piece = read.data?.piece;
  return (
    <DetailDrawer
      open
      onClose={onClose}
      title={piece?.name ?? tagNo}
      subtitle={piece ? [piece.collection || piece.style || piece.kind, piece.size].filter(Boolean).join(' · ') || undefined : undefined}
      hero={
        piece
          ? {
              label: 'Pure gold in this piece',
              value: <span className="font-mono text-[26px] font-semibold tabular text-ink">{piece.pureGoldG} g</span>,
              note: `${piece.grossG} g on the scale, minus ${piece.stoneG} g of stones, pearls and lac`,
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
  const { serverNow, role } = useSession();
  const { go } = useNavigation();
  const sold = soldLine(piece, serverNow());
  // A billed or scrapped piece is closed and cannot be stopped (EP-24-S7 AC4).
  const canStop = role !== 'karigar' && piece.status !== 'billed' && piece.status !== 'scrapped';
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <StatusChip kind="piece" value={piece.status} label={headerWord(piece)} />
        {piece.status === 'in_stock' && (
          <Button variant="primary" size="sm" onClick={() => go('stock-out', { pieceId: piece.tagNo })}>
            Add to a sale
          </Button>
        )}
      </div>
      <div className="mb-4 space-y-2">
        {piece.status === 'billed' && (
          <Notice tone="wait">
            {sold && <>{sold}. Sale date {fmtAuditTime(piece.soldAt ?? '')}. </>}
            {piece.stockOut && <>Tax invoice {piece.stockOut.invoiceNo}. </>}Its weights are locked.
          </Notice>
        )}
        {piece.status === 'stopped' && <Notice tone="stop">{PIECE_MESSAGES.stopped}</Notice>}
        {piece.status === 'scrapped' && <Notice tone="stop">{piece.tagNo} is scrapped. Its weights are locked.</Notice>}
        <ProblemBanner targetKind="piece" targetId={piece.tagNo} />
        {canStop && <StopTheLine targetKind="piece" targetId={piece.tagNo} />}
      </div>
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
      <DrawerSection title="Weight breakdown">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Fact label="On the scale">
            <span className="font-mono tabular">{piece.grossG} g</span>
          </Fact>
          <Fact label="Stones, pearls, lac">
            <span className="font-mono tabular">{piece.stoneG} g</span>
          </Fact>
          <Fact label="Pure gold">
            <span className="font-mono tabular">{piece.pureGoldG} g</span>
          </Fact>
        </dl>
      </DrawerSection>
      <DrawerSection title={`Edit history · ${piece.edits.length} ${piece.edits.length === 1 ? 'entry' : 'entries'}`}>
        <EditHistory edits={piece.edits} />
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
/** Applied edits, oldest first: old and new value, who asked and when. */
export function EditHistory({ edits }: { edits: PieceFacts['edits'] }) {
  if (edits.length === 0) return <p>No edits. The weights are as tagged.</p>;
  return (
    <ul className="space-y-3">
      {edits.map((e) => (
        <li key={`${e.field}|${e.at}|${e.before}|${e.after}`}>
          <p className="font-semibold text-ink">
            {wordsFor(e.field)}: {editValue(e.field, e.before)} → {editValue(e.field, e.after)}
          </p>
          <p className="text-ink-3">{[e.askedBy ?? 'not recorded', e.at ? fmtAuditTime(e.at) : null].filter(Boolean).join(' · ')}</p>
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
