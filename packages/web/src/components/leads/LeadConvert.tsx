import { LEAD_ROUTE_MESSAGES } from '@goldsmith/shared';
import { useState } from 'react';
import { useAction } from '../../query/use-action';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Button, Card, Notice, PageHeader, Pill, QueryBoundary, SectionLabel, Select, StatusChip } from '../ui';
import { MarkLost, startWorkingLead } from './LeadDrawer';
import { leadRoutingQuery, linkLeadLineToStock, unlinkLeadLine } from './convert-queries';
import { convertSubtitle, lineTitle, makeItParams, titleHead } from './convert-rows';
import type { LineMatch, RoutingLead, RoutingLine } from './convert-rows';
import { canMarkLost } from './lead-rows';
type StockRoute = Extract<NonNullable<RoutingLine['route']>, { kind: 'stock' }>;
type MakeRoute = Extract<NonNullable<RoutingLine['route']>, { kind: 'make' }>;
const JOB_CHIPS = ['sent', 'accepted', 'on_bench', 'ready', 'handed_over', 'stopped'] as const;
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
  return (
    <Card>
      <h3 className="text-[17px] font-semibold text-ink">{lineTitle(line)}</h3>
      <QueryBoundary label="matching pieces" query={pagedBoundaryQuery(matches)}>
        <div className="mt-0.5 flex flex-wrap items-start justify-between gap-3">
          <p className="min-w-[14rem] text-sm text-ink-3">
            {aroundText(line)}
            {chosen ? `${chosen.tagNo} matches what they described · ${chosen.pureGoldG} g, in the showcase` : 'nothing like it in stock right now'}
          </p>
          <Pill>{found ? 'already here — no need to make it' : 'best made fresh'}</Pill>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Button variant={found ? 'secondary' : 'primary'} disabled={glance} onClick={() => go('order-copy', makeItParams(lead.leadId, line.lineNo))}>
            {MAKE_LABEL}
          </Button>
          {matches.items.length > 1 && (
            <Select aria-label="Which piece to link" className="max-w-xs" value={chosen?.tagNo ?? ''} onChange={(e) => setPicked(e.target.value)}>
              {matches.items.map((p) => (
                <option key={p.tagNo} value={p.tagNo}>
                  {matchLabel(p)}
                </option>
              ))}
            </Select>
          )}
          {matches.hasMore && (
            <Button variant="quiet" onClick={matches.loadMore} disabled={matches.loadingMore}>
              Load more
            </Button>
          )}
          {found && (
            <ActionButton
              variant={chosen ? 'primary' : 'secondary'}
              busy={link.busy}
              disabled={glance || qty > 1 || !chosen}
              onClick={() => chosen && void link.run({ leadId: lead.leadId, lineNo: line.lineNo, tagNo: chosen.tagNo })}
            >
              {`Link ${chosen?.tagNo ?? ''} to this line`}
            </ActionButton>
          )}
          {qty > 1 && found && <p className="w-full text-sm text-ink-3">{LEAD_ROUTE_MESSAGES.oneLink(qty)}</p>}
        </div>
        <div className="mt-2">
          <ActionError refusal={link.refusal} maybeNotSaved={link.maybeNotSaved} onRetry={() => void link.retry()} busy={link.busy} />
        </div>
      </QueryBoundary>
    </Card>
  );
}
function StockLine({ lead, line, route }: { lead: RoutingLead; line: RoutingLine; route: StockRoute }) {
  const piece = route.piece;
  const unlink = useAction(unlinkLeadLine);
  const sentence =
    piece.gone === 'sold'
      ? LEAD_ROUTE_MESSAGES.goneSold(piece.tagNo)
      : piece.gone === 'scrapped'
        ? LEAD_ROUTE_MESSAGES.goneScrapped(piece.tagNo)
        : piece.status === 'stopped'
          ? LEAD_ROUTE_MESSAGES.stopped(piece.tagNo)
          : null;
  const content = (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-paper p-3">
        <StatusChip kind="piece" value={piece.status} />
        <p className="min-w-[12rem] flex-1 text-sm text-ink-2">
          {sentence ?? `${piece.tagNo} · ${piece.pureGoldG} g gold. ${LEAD_ROUTE_MESSAGES.notReserved(piece.tagNo)}`}
        </p>
        <ActionButton variant="secondary" busy={unlink.busy} onClick={() => void unlink.run({ leadId: lead.leadId, lineNo: line.lineNo })} aria-label={`Unlink ${piece.tagNo}`}>
          Unlink
        </ActionButton>
      </div>
      <div className="mt-2">
        <ActionError refusal={unlink.refusal} maybeNotSaved={unlink.maybeNotSaved} onRetry={() => void unlink.retry()} busy={unlink.busy} />
      </div>
    </>
  );
  return (
    <Card>
      <h3 className="text-[17px] font-semibold text-ink">{lineTitle(line)}</h3>
      <p className="mt-0.5 text-sm text-ink-3">
        {aroundText(line)}
        {piece.gone ? 'the piece has left stock' : piece.status === 'stopped' ? 'the piece is stopped' : 'linked to stock'}
      </p>
      {content}
      {piece.gone && <OtherMatches lead={lead} line={line} />}
    </Card>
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
      <Button variant="secondary" disabled>
        {MAKE_LABEL}
      </Button>
    </div>
  );
}
function MakeLine({ line, route }: { line: RoutingLine; route: MakeRoute }) {
  const known = (JOB_CHIPS as readonly string[]).includes(route.job.status);
  return (
    <Card>
      <h3 className="text-[17px] font-semibold text-ink">{lineTitle(line)}</h3>
      <p className="mt-0.5 text-sm text-ink-3">
        {aroundText(line)}
        routed
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-paper p-3">
        {known && <StatusChip kind="job" value={route.job.status as (typeof JOB_CHIPS)[number]} />}
        <p className="text-sm text-ink-2">
          Order copy sent as {route.job.jobId}
          {route.job.karigarName ? ` to ${route.job.karigarName}` : ''}.
        </p>
      </div>
    </Card>
  );
}
/** The count, the sentence by state, "I am working on this" and "Mark lost" (EP-30-S6). The counts and the state come from the server. */
function Foot({ lead }: { lead: RoutingLead }) {
  const { can } = useSession();
  const start = useAction(startWorkingLead);
  return (
    <Card className="mt-5 space-y-4 bg-paper">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[15px] font-semibold text-ink">
            {lead.routedCount} of {lead.lineCount} {lead.lineCount === 1 ? 'line' : 'lines'} routed
          </p>
          <p className="text-sm text-ink-3">
            {lead.state === 'converted'
              ? 'Every item has been routed one way or the other, so this lead is converted.'
              : 'The lead is only converted once every item on it has been routed one way or the other.'}
          </p>
        </div>
        {lead.state === 'opened' && can('startWorkingLead') && (
          <div className="flex flex-col items-start gap-1">
            <ActionButton variant="secondary" busy={start.busy} onClick={() => void start.run({ leadId: lead.leadId })}>
              I am working on this
            </ActionButton>
            <ActionError refusal={start.refusal} maybeNotSaved={start.maybeNotSaved} onRetry={() => void start.retry()} busy={start.busy} />
          </div>
        )}
      </div>
      {canMarkLost(lead.state) && can('markLeadLost') && <MarkLost leadId={lead.leadId} />}
    </Card>
  );
}
