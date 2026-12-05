import type { LeadSource } from '@goldsmith/shared';
import { AlertTriangle, Mail, MessageCircle, Plus, Store } from 'lucide-react';
import { useState } from 'react';
import { defineQuery } from '../../query/query-client';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { Button, Card, PageHeader, Pill, QueryBoundary, ReadError, SectionLabel, StatusChip, cn } from '../ui';
import { LeadDrawer } from './LeadDrawer';
import { emptyTabSentence, LEAD_TAB_LABELS, opensReview, slaLine, tabLabel } from './lead-rows';
import type { LeadRow, LeadTab } from './lead-rows';
import { sourceLabel } from './util';
const sourceIcon: Record<LeadSource, typeof Mail> = { whatsapp: MessageCircle, email: Mail, counter: Store };
/**
 * The leads inbox (EP-28-S6, S7). Staff and the owner; rows, counts, ages and SLA labels come from the server.
 * A lead that needs a glance opens lead-review to be checked and kept (EP-29-S8); any other opens the drawer.
 */
export function LeadInbox() {
  const { can } = useSession();
  const { route } = useNavigation();
  if (!can('listLeads')) {
    return (
      <div>
        <PageHeader title="Leads" />
        <Card>
          <p className="text-[15px] text-ink-2">Your role cannot see the leads.</p>
        </Card>
      </div>
    );
  }
  return <Inbox broadcastId={route.params?.broadcastId} />;
}
/** The inbox; `broadcastId` lists only the leads that answer that broadcast (EP-34-S9 AC5). */
export function Inbox({ broadcastId }: { broadcastId?: string }) {
  const { go, route } = useNavigation();
  const { can } = useSession();
  const [tab, setTab] = useState<LeadTab>('glance');
  const [selected, setSelected] = useState<string | null>(route.params?.leadId ?? null);
  const input = { tab, ...(broadcastId ? { broadcastId } : {}) };
  const list = usePagedQuery({ op: 'listLeads', input });
  // The first page's entry: it carries the three tab totals.
  const first = useQuery(defineQuery({ op: 'listLeads', input }));
  const counts = first.data?.counts;
  return (
    <div>
      <PageHeader
        title="Leads"
        subtitle="Orders that came in by message, and ones you took at the counter. Nothing a customer sends is ever dropped."
        actions={
          can('createLead') ? (
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => go('lead-create')}>
              Add a lead by hand
            </Button>
          ) : undefined
        }
      />
      <div role="tablist" aria-label="Lead lists" className="mb-4 flex flex-wrap items-center gap-2 border-b border-line">
        {LEAD_TAB_LABELS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              '-mb-px min-h-11 border-b-2 px-4 text-sm font-semibold',
              tab === t.id ? 'border-gold text-ink' : 'border-transparent text-ink-3 hover:text-ink',
            )}
          >
            {tabLabel(t.id, counts)}
          </button>
        ))}
        <span className="ml-auto pb-2 text-[13px] text-ink-4">Oldest first</span>
      </div>
      {broadcastId && (
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-gold bg-gold-soft py-1 pl-3 pr-1 text-sm font-semibold text-gold-ink">
          <span>Replies to {broadcastId}</span>
          <button type="button" aria-label="Show all leads" onClick={() => go('leads')} className="rounded-full px-2 py-1 hover:bg-surface">
            ×
          </button>
        </p>
      )}
      <QueryBoundary label="leads" query={pagedBoundaryQuery(list)}>
        {list.items.length === 0 ? (
          <Card>
            <p className="text-[15px] text-ink-2">{emptyTabSentence(tab)}</p>
          </Card>
        ) : (
          <ul className="space-y-3">
            {list.items.map((l) => (
              <li key={l.leadId}>
                <LeadRowCard lead={l} onOpen={() => (opensReview(l) ? go('lead-review', { leadId: l.leadId }) : setSelected(l.leadId))} />
              </li>
            ))}
          </ul>
        )}
      </QueryBoundary>
      {list.loadMoreError && (
        <div className="mt-3">
          <ReadError message={list.loadMoreError.message} code={list.loadMoreError.code} onRetry={list.loadMore} />
        </div>
      )}
      {list.loadingMore && <p className="mt-3 text-sm text-ink-3">Loading the leads…</p>}
      {list.hasMore && !list.loadingMore && !list.loadMoreError && (
        <div className="mt-4">
          <Button onClick={list.loadMore}>Load more</Button>
        </div>
      )}
      <p className="mt-4 text-sm text-ink-3">
        A message we cannot read still becomes a lead, flagged in red. It is never thrown away. The clock just starts ticking on it like any other.
      </p>
      <section className="mt-8">
        <SectionLabel className="mb-3">Every lead arrives one of two ways</SectionLabel>
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <h4 className="text-[15px] font-semibold text-ink">1 · By itself</h4>
            <p className="mt-1 text-sm text-ink-2">
              A PO comes by email or WhatsApp. The system reads it and makes the lead on its own, so you never retype it. If it read cleanly, open and work it. If it was unsure, or could not read at all, it is flagged for a few seconds of your eyes.
            </p>
          </Card>
          <Card>
            <h4 className="text-[15px] font-semibold text-ink">2 · You add it by hand</h4>
            <p className="mt-1 text-sm text-ink-2">
              A walk-in or a phone call. You type it straight in. There is no message to read, so there is nothing to check. This is the preorder you raise at the counter. From here it behaves exactly like one that arrived by message.
            </p>
          </Card>
        </div>
      </section>
      {selected && <LeadDrawer key={selected} leadId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
function LeadRowCard({ lead: l, onOpen }: { lead: LeadRow; onOpen: () => void }) {
  const Icon = sourceIcon[l.source];
  const sla = slaLine(l);
  const unreadable = l.confidence === 'unreadable';
  const glance = l.state === 'needs_glance';
  const cta = glance ? (unreadable ? 'Open and read' : l.confidence === 'unsure' ? 'Check and keep' : 'Open') : 'Open';
  return (
    <Card className={cn('flex flex-wrap items-center gap-4 border-l-4', unreadable || sla?.late ? 'border-l-stop' : glance ? 'border-l-wait' : 'border-l-live')}>
      <div className="min-w-[16rem] flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          {glance ? (
            unreadable ? (
              <StatusChip tone="stop" label="Please check" />
            ) : l.confidence === 'unsure' ? (
              <StatusChip tone="wait" label="Fields to confirm" />
            ) : (
              <StatusChip tone="live" label="Read cleanly" />
            )
          ) : (
            <StatusChip kind="lead" value={l.state} />
          )}
          <Pill>
            <Icon size={14} className="mr-1" aria-hidden />
            {sourceLabel[l.source]}
          </Pill>
          <span className="font-mono text-[13px] text-ink-4">{l.leadId}</span>
        </div>
        <p className="text-[15px] font-semibold text-ink">{l.title}</p>
        <p className="mt-1 text-sm text-ink-3">{l.ageLabel}</p>
        {sla && (
          <p className={cn('mt-1 flex items-center gap-1.5 text-sm font-semibold', sla.late ? 'text-stop' : 'text-ink-3')}>
            {sla.late && <AlertTriangle size={15} aria-hidden />}
            {sla.label}
          </p>
        )}
        {!sla && l.state === 'being_worked' && <p className="mt-1 text-sm font-semibold text-live">being worked</p>}
      </div>
      <Button variant={glance ? 'primary' : 'secondary'} onClick={onOpen}>
        {cta}
      </Button>
    </Card>
  );
}
