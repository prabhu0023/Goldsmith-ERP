import { LEAD_ROUTE_MESSAGES } from '@goldsmith/shared';
import { useState } from 'react';
import { useAction } from '../../query/use-action';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, Pill, QueryBoundary, SectionLabel, Select, StatusChip } from '../ui';
import { LeadApprovalsSection } from './LeadApprovals';
import { MarkLost, startWorkingLead } from './LeadDrawer';
import { leadRoutingQuery, linkLeadLineToStock, unlinkLeadLine } from './convert-queries';
import { convertSubtitle, fulfilmentOf, hasSale, lineTitle, linkedPieces, makeItParams, sellableTags, sellParams, titleHead } from './convert-rows';
import type { LinkedPiece, LineMatch, RoutingLead, RoutingLine, StockRoute } from './convert-rows';
import { canMarkLost } from './lead-rows';
import { WorkOrderInfo } from './WorkOrderInfo';
type MakeRoute = Extract<NonNullable<RoutingLine['route']>, { kind: 'make' }>;
const MAKE_LABEL = 'Make it — order to karigar';
/** `lead-convert` (EP-30-S3 to S8): the route params name the lead and, after a send, the new job. */
export function LeadConvert() {
  const { route } = useNavigation();
  return <LeadConvertView leadId={route.params?.leadId ?? ''} sent={route.params?.sent ?? null} />;
}
/** What happens to each line of one lead: link a piece from stock, or make it (EP-30). */
export function LeadConvertView({ leadId, sent }: { leadId: string; sent: string | null }) {
  const { go } = useNavigation();
  const routing = useQuery(leadRoutingQuery(leadId));
  const lead = routing.data?.lead;
  if (!leadId) {
    return (
      <div>
        <PageHeader title="Convert a lead" />
        <Card>
          <p className="mb-3 text-[15px] text-ink-2">That lead was not found.</p>
          <Button onClick={() => go('leads')}>Back to leads</Button>
        </Card>
      </div>
    );
  }
  return (
    <div>
      <Button variant="quiet" onClick={() => go('leads')} className="mb-2 -ml-3">
        All leads
      </Button>
      <QueryBoundary label="lead" query={routing}>
        {lead && <ConvertBody lead={lead} sent={sent} />}
      </QueryBoundary>
    </div>
  );
}
function ConvertBody({ lead, sent }: { lead: RoutingLead; sent: string | null }) {
  const { go } = useNavigation();
  const glance = lead.state === 'needs_glance';
  const sentJob = sent ? lead.lines.map((l) => l.route).find((r): r is MakeRoute => r?.kind === 'make' && r.job.jobId === sent) : undefined;
  return (
    <>
      <PageHeader
        title={`${titleHead(lead.title)} · what happens to this lead?`}
        subtitle={convertSubtitle(lead)}
        actions={<StatusChip kind="lead" value={lead.state} />}
      />
      {glance && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Notice tone="wait">This lead has not been checked yet.</Notice>
          <Button variant="primary" onClick={() => go('lead-review', { leadId: lead.leadId })}>
            Check and keep it first
          </Button>
        </div>
      )}
      {sent && (
        <div className="mb-4">
          <Notice tone="live">
            Order copy sent. {sent} is on {sentJob?.job.karigarName ?? 'the karigar'}’s phone, waiting to be accepted.
          </Notice>
        </div>
      )}
      <SectionLabel className="mb-3">Two ways to meet it · per item, so a lead can split both ways</SectionLabel>
      <ul className="space-y-4">
        {lead.lines.map((line) => (
          <li key={line.lineNo}>
            <LineCard lead={lead} line={line} />
          </li>
        ))}
      </ul>
      <LeadApprovalsSection leadId={lead.leadId} as="card" />
      <Foot lead={lead} />
    </>
  );
}
function LineCard({ lead, line }: { lead: RoutingLead; line: RoutingLine }) {
  const route = line.route;
  if (!route) return <UnroutedLine lead={lead} line={line} />;
  if (route.kind === 'make') return <MakeLine line={line} route={route} />;
  return <StockLine lead={lead} line={line} route={route} />;
}
/** "around 80.0000 g each · " ahead of what the line says about stock. */
const aroundText = (line: RoutingLine): string => (line.approxWeightG !== null ? `around ${line.approxWeightG} g${(line.qty ?? 1) > 1 ? ' each' : ''} · ` : '');
const matchLabel = (p: LineMatch): string => `${p.tagNo} · ${p.pureGoldG} g gold`;
function UnroutedLine({ lead, line }: { lead: RoutingLead; line: RoutingLine }) {
  const { go } = useNavigation();
  const matches = usePagedQuery({ op: 'listLeadLineMatches', input: { leadId: lead.leadId, lineNo: line.lineNo } });
  const link = useAction(linkLeadLineToStock);
  const [picked, setPicked] = useState('');
  const qty = line.qty ?? 1;
  const glance = lead.state === 'needs_glance';
  const chosen = matches.items.find((p) => p.tagNo === picked) ?? matches.items[0];
  const found = matches.items.length > 0;
  const fulfilment = fulfilmentOf(lead);
  // A lead is sold from stock or made, not both (EP-30): each kind hides the other's controls with the server's sentence.
  const canMake = fulfilment !== 'stock';
  const canLink = fulfilment !== 'make';
  return (
    <Card>
      <h3 className="text-[17px] font-semibold text-ink">{lineTitle(line)}</h3>
      <QueryBoundary label="matching pieces" query={pagedBoundaryQuery(matches)}>
        <div className="mt-0.5 flex flex-wrap items-start justify-between gap-3">
          <p className="min-w-[14rem] text-sm text-ink-3">
            {aroundText(line)}
            {chosen ? `${chosen.tagNo} matches what they described · ${chosen.pureGoldG} g, in the showcase` : 'nothing like it in stock right now'}
          </p>
          {canLink && canMake && <Pill>{found ? 'already here — no need to make it' : 'best made fresh'}</Pill>}
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          {canMake ? (
            <Button variant={found ? 'secondary' : 'primary'} disabled={glance} onClick={() => go('order-copy', makeItParams(lead.leadId, line.lineNo))}>
              {MAKE_LABEL}
            </Button>
          ) : (
            <p className="w-full text-sm text-ink-3">{LEAD_ROUTE_MESSAGES.otherKind('stock')}</p>
          )}
          {!canLink && <p className="w-full text-sm text-ink-3">{LEAD_ROUTE_MESSAGES.otherKind('make')}</p>}
          {canLink && matches.items.length > 1 && (
            <Select aria-label="Which piece to link" className="max-w-xs" value={chosen?.tagNo ?? ''} onChange={(e) => setPicked(e.target.value)}>
              {matches.items.map((p) => (
                <option key={p.tagNo} value={p.tagNo}>
                  {matchLabel(p)}
                </option>
              ))}
            </Select>
          )}
          {canLink && matches.hasMore && (
            <Button variant="quiet" onClick={matches.loadMore} disabled={matches.loadingMore}>
              Load more
            </Button>
          )}
          {canLink && found && (
            <ActionButton
              variant={chosen ? 'primary' : 'secondary'}
              busy={link.busy}
              disabled={glance || !chosen}
              onClick={() => chosen && void link.run({ leadId: lead.leadId, lineNo: line.lineNo, tagNo: chosen.tagNo })}
            >
              {`Link ${chosen?.tagNo ?? ''} to this line`}
            </ActionButton>
          )}
          {canLink && qty > 1 && <p className="w-full text-sm text-ink-3">{`This line takes up to ${qty} pieces. Link them one at a time.`}</p>}
        </div>
        <div className="mt-2">
          <ActionError refusal={link.refusal} maybeNotSaved={link.maybeNotSaved} onRetry={() => void link.retry()} busy={link.busy} />
        </div>
      </QueryBoundary>
      {canLink && <StockSearch lead={lead} line={line} exclude={[]} disabled={glance} />}
    </Card>
  );
}
/**
 * Find any piece that can be sold, by tag, HUID or name (listPieces, `can_sell`), and link it to the
 * line. Shown even when the matcher finds nothing, since a lead's words may not match the piece's kind.
 */
function StockSearch({ lead, line, exclude, disabled }: { lead: RoutingLead; line: RoutingLine; exclude: readonly string[]; disabled: boolean }) {
  const [q, setQ] = useState('');
  return (
    <div className="mt-4 border-t border-line pt-3">
      <Field label="Find a piece in stock" hint="Tag, HUID or name.">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="TAG-8841" className="max-w-xs font-mono" aria-label={`Find a piece in stock for line ${line.lineNo + 1}`} />
      </Field>
      {q.trim() !== '' && <StockSearchResults lead={lead} line={line} q={q.trim()} exclude={exclude} disabled={disabled} />}
    </div>
  );
}
function StockSearchResults({ lead, line, q, exclude, disabled }: { lead: RoutingLead; line: RoutingLine; q: string; exclude: readonly string[]; disabled: boolean }) {
  const found = usePagedQuery({ op: 'listPieces', input: { filter: 'can_sell', q } });
  const link = useAction(linkLeadLineToStock);
  const items = found.items.filter((p) => !exclude.includes(p.tagNo));
  return (
    <QueryBoundary label="pieces" query={pagedBoundaryQuery(found)}>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-ink-3">No piece in stock matches that.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {items.map((p) => (
            <li key={p.tagNo} className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-2">
              <span>
                {p.name} · <span className="font-mono">{p.tagNo}</span> · {p.pureGoldG} g gold
              </span>
              <ActionButton
                variant="secondary"
                size="sm"
                busy={link.busy}
                disabled={disabled}
                onClick={() => void link.run({ leadId: lead.leadId, lineNo: line.lineNo, tagNo: p.tagNo })}
              >
                {`Link ${p.tagNo}`}
              </ActionButton>
            </li>
          ))}
        </ul>
      )}
      {found.hasMore && (
        <Button variant="quiet" onClick={found.loadMore} disabled={found.loadingMore}>
          Load more
        </Button>
      )}
      <div className="mt-2">
        <ActionError refusal={link.refusal} maybeNotSaved={link.maybeNotSaved} onRetry={() => void link.retry()} busy={link.busy} />
      </div>
    </QueryBoundary>
  );
}
/** What one linked piece says: sold for the lead, sold elsewhere, scrapped, stopped, or in stock and not reserved. */
function pieceSentence(piece: LinkedPiece): string {
  if (piece.soldOn) return `${piece.tagNo} sold for this lead · ${piece.soldOn}.`;
  if (piece.notice) return piece.notice;
  if (piece.gone === 'sold') return LEAD_ROUTE_MESSAGES.goneSold(piece.tagNo);
  if (piece.gone === 'scrapped') return LEAD_ROUTE_MESSAGES.goneScrapped(piece.tagNo);
  if (piece.status === 'stopped') return LEAD_ROUTE_MESSAGES.stopped(piece.tagNo);
  return `${piece.tagNo} · ${piece.pureGoldG} g gold. ${LEAD_ROUTE_MESSAGES.notReserved(piece.tagNo)}`;
}
function StockLine({ lead, line, route }: { lead: RoutingLead; line: RoutingLine; route: StockRoute }) {
  const pieces = linkedPieces(route);
  const qty = line.qty ?? 1;
  const first = pieces[0] ?? route.piece;
  const lostToStock = pieces.some((p) => p.gone && !p.soldOn);
  const status =
    qty > 1
      ? `${pieces.length} of ${qty} pieces linked`
      : first.soldOn
        ? 'sold from stock'
        : first.gone
          ? 'the piece has left stock'
          : first.status === 'stopped'
            ? 'the piece is stopped'
            : 'linked to stock';
  const canAdd = pieces.length < qty && lead.state !== 'lost' && fulfilmentOf(lead) !== 'make';
  return (
    <Card>
      <h3 className="text-[17px] font-semibold text-ink">{lineTitle(line)}</h3>
      <p className="mt-0.5 text-sm text-ink-3">
        {aroundText(line)}
        {status}
      </p>
      <ul className="mt-4 space-y-2">
        {pieces.map((p) => (
          <LinkedPieceRow key={p.tagNo} lead={lead} line={line} piece={p} />
        ))}
      </ul>
      {canAdd && <AddPiece lead={lead} line={line} exclude={pieces.map((p) => p.tagNo)} />}
      {lostToStock && <OtherMatches lead={lead} line={line} />}
    </Card>
  );
}
function LinkedPieceRow({ lead, line, piece }: { lead: RoutingLead; line: RoutingLine; piece: LinkedPiece }) {
  const unlink = useAction(unlinkLeadLine);
  return (
    <li>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-paper p-3">
        <StatusChip kind="piece" value={piece.status} />
        <p className="min-w-[12rem] flex-1 text-sm text-ink-2">{pieceSentence(piece)}</p>
        {!piece.soldOn && (
          <ActionButton
            variant="secondary"
            busy={unlink.busy}
            onClick={() => void unlink.run({ leadId: lead.leadId, lineNo: line.lineNo, tagNo: piece.tagNo })}
            aria-label={`Unlink ${piece.tagNo}`}
          >
            Unlink
          </ActionButton>
        )}
      </div>
      <div className="mt-2">
        <ActionError refusal={unlink.refusal} maybeNotSaved={unlink.maybeNotSaved} onRetry={() => void unlink.retry()} busy={unlink.busy} />
      </div>
    </li>
  );
}
/** A line with room for more pieces: link another match, or find one in stock. */
function AddPiece({ lead, line, exclude }: { lead: RoutingLead; line: RoutingLine; exclude: readonly string[] }) {
  const matches = usePagedQuery({ op: 'listLeadLineMatches', input: { leadId: lead.leadId, lineNo: line.lineNo } });
  const link = useAction(linkLeadLineToStock);
  const [picked, setPicked] = useState('');
  const glance = lead.state === 'needs_glance';
  const options = matches.items.filter((p) => !exclude.includes(p.tagNo));
  const chosen = options.find((p) => p.tagNo === picked) ?? options[0];
  return (
    <div className="mt-4">
      <SectionLabel className="mb-2">Add another piece</SectionLabel>
      <QueryBoundary label="matching pieces" query={pagedBoundaryQuery(matches)}>
        {options.length > 0 && (
          <div className="flex flex-wrap items-end gap-3">
            {options.length > 1 && (
              <Select aria-label="Which piece to link" className="max-w-xs" value={chosen?.tagNo ?? ''} onChange={(e) => setPicked(e.target.value)}>
                {options.map((p) => (
                  <option key={p.tagNo} value={p.tagNo}>
                    {matchLabel(p)}
                  </option>
                ))}
              </Select>
            )}
            <ActionButton
              variant="primary"
              busy={link.busy}
              disabled={glance || !chosen}
              onClick={() => chosen && void link.run({ leadId: lead.leadId, lineNo: line.lineNo, tagNo: chosen.tagNo })}
            >
              {`Link ${chosen?.tagNo ?? ''} to this line`}
            </ActionButton>
          </div>
        )}
        <div className="mt-2">
          <ActionError refusal={link.refusal} maybeNotSaved={link.maybeNotSaved} onRetry={() => void link.retry()} busy={link.busy} />
        </div>
      </QueryBoundary>
      <StockSearch lead={lead} line={line} exclude={exclude} disabled={glance} />
    </div>
  );
}
/** The other in-stock matches beside a gone piece, and "Make it" waiting for the unlink (EP-30-S8 AC2). */
function OtherMatches({ lead, line }: { lead: RoutingLead; line: RoutingLine }) {
  const matches = usePagedQuery({ op: 'listLeadLineMatches', input: { leadId: lead.leadId, lineNo: line.lineNo } });
  return (
    <div className="mt-4 space-y-2">
      <QueryBoundary label="matching pieces" query={pagedBoundaryQuery(matches)}>
        {matches.items.length > 0 ? (
          <>
            <SectionLabel>Other pieces that match</SectionLabel>
            <ul className="space-y-1 text-sm text-ink-2">
              {matches.items.map((p) => (
                <li key={p.tagNo}>{matchLabel(p)}</li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-ink-3">nothing like it in stock right now</p>
        )}
      </QueryBoundary>
      {fulfilmentOf(lead) === 'stock' ? (
        <p className="text-sm text-ink-3">{LEAD_ROUTE_MESSAGES.otherKind('stock')}</p>
      ) : (
        <Button variant="secondary" disabled>
          {MAKE_LABEL}
        </Button>
      )}
    </div>
  );
}
function MakeLine({ line, route }: { line: RoutingLine; route: MakeRoute }) {
  const { can } = useSession();
  return (
    <Card>
      <h3 className="text-[17px] font-semibold text-ink">{lineTitle(line)}</h3>
      <p className="mt-0.5 text-sm text-ink-3">
        {aroundText(line)}
        routed
      </p>
      <p className="mt-3 text-sm text-ink-2">
        Order copy sent as {route.job.jobId}
        {route.job.karigarName ? ` to ${route.job.karigarName}` : ''}.
      </p>
      <div className="mt-3">
        <WorkOrderInfo route={route} canOpen={can('readJobTracker')} />
      </div>
    </Card>
  );
}
/** The count, the sentence by state, "I am working on this" and "Mark lost" (EP-30-S6). The counts and the state come from the server. */
function Foot({ lead }: { lead: RoutingLead }) {
  const { can } = useSession();
  const { go } = useNavigation();
  const start = useAction(startWorkingLead);
  const stock = fulfilmentOf(lead) === 'stock';
  const sold = hasSale(lead);
  const sellable = sellableTags(lead);
  return (
    <Card className="mt-5 space-y-4 bg-paper">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[15px] font-semibold text-ink">
            {stock
              ? `${lead.soldLineCount ?? 0} of ${lead.lineCount} ${lead.lineCount === 1 ? 'line' : 'lines'} sold`
              : `${lead.routedCount} of ${lead.lineCount} ${lead.lineCount === 1 ? 'line' : 'lines'} routed`}
          </p>
          <p className="text-sm text-ink-3">
            {stock
              ? lead.state === 'converted'
                ? 'Every item has been sold from stock, so this lead is converted.'
                : 'A lead sold from stock is converted once every item on it is sold.'
              : lead.state === 'converted'
                ? 'Every item has been routed one way or the other, so this lead is converted.'
                : 'The lead is only converted once every item on it has been routed one way or the other.'}
          </p>
        </div>
        {lead.state !== 'lost' && can('createApproval') && (
          <Button variant="secondary" disabled={lead.state === 'needs_glance'} onClick={() => go('approval-new', { leadId: lead.leadId })}>
            Send on approval
          </Button>
        )}
        {stock && lead.state !== 'lost' && can('stockOut') && (
          <Button variant="primary" disabled={sellable.length === 0 || lead.state === 'needs_glance'} onClick={() => go('stock-out', sellParams(lead))}>
            Sell these pieces
          </Button>
        )}
        {lead.state === 'opened' && can('startWorkingLead') && (
          <div className="flex flex-col items-start gap-1">
            <ActionButton variant="secondary" busy={start.busy} onClick={() => void start.run({ leadId: lead.leadId })}>
              I am working on this
            </ActionButton>
            <ActionError refusal={start.refusal} maybeNotSaved={start.maybeNotSaved} onRetry={() => void start.retry()} busy={start.busy} />
          </div>
        )}
      </div>
      {canMarkLost(lead.state) && can('markLeadLost') && (sold ? <p className="text-sm text-ink-3">{LEAD_ROUTE_MESSAGES.hasSale}</p> : <MarkLost leadId={lead.leadId} />)}
    </Card>
  );
}
