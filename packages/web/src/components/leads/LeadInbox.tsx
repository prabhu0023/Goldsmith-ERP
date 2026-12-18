import { Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { defineQuery } from '../../query/query-client';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { Button, Card, Disclosure, Input, PageHeader, QueryBoundary, ReadError, Select } from '../ui';
import { LeadDrawer } from './LeadDrawer';
import { LeadRowCard } from './LeadRowCard';
import {
  filterLeads,
  filteredEmptySentence,
  LEAD_VIEWS,
  shopEmptySentence,
  SOURCE_VIEWS,
  viewEmptySentence,
  viewFiltersLoaded,
  viewLabel,
  viewTab,
} from './lead-list';
import type { LeadView } from './lead-list';
import { opensReview } from './lead-rows';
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
  const { can, serverNow } = useSession();
  const [view, setView] = useState<LeadView>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(route.params?.leadId ?? null);
  // A minute tick re-renders the page so "2 h ago" and the "New" label follow the server clock.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);
  // Always newest first, so the latest lead is the first row.
  const input = { tab: viewTab(view), order: 'newest' as const, ...(broadcastId ? { broadcastId } : {}) };
  const list = usePagedQuery({ op: 'listLeads', input });
  // The first page's entry: it carries the three tab totals.
  const first = useQuery(defineQuery({ op: 'listLeads', input }));
  const counts = first.data?.counts;
  const nowMs = serverNow();
  const searching = query.trim() !== '';
  const shown = filterLeads(list.items, { query, view });
  const open = (l: (typeof list.items)[number]) => (opensReview(l) ? go('lead-review', { leadId: l.leadId }) : setSelected(l.leadId));
  const option = (v: { id: LeadView }) => (
    <option key={v.id} value={v.id}>
      {viewLabel(v.id, counts)}
    </option>
  );
  return (
    <div>
      <PageHeader
        title="Leads"
        subtitle="Newest first"
        actions={
          can('createLead') ? (
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => go('lead-create')}>
              Add a lead by hand
            </Button>
          ) : undefined
        }
      />
      {broadcastId && (
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-gold bg-gold-soft py-1 pl-3 pr-1 text-sm font-semibold text-gold-ink">
          <span>Replies to {broadcastId}</span>
          <button type="button" aria-label="Show all leads" onClick={() => go('leads')} className="rounded-full px-2 py-1 hover:bg-surface">
            ×
          </button>
        </p>
      )}
      <div className="mb-4 grid grid-cols-[1fr_auto] gap-3">
        <div className="relative min-w-0">
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" />
          <Input type="search" aria-label="Search leads" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or item" className="pl-9" />
        </div>
        <Select aria-label="Show" value={view} onChange={(e) => setView(e.target.value as LeadView)} className="w-40 font-semibold sm:w-56">
          {LEAD_VIEWS.map(option)}
          <optgroup label="Where it came from">{SOURCE_VIEWS.map(option)}</optgroup>
        </Select>
      </div>
      {(searching || viewFiltersLoaded(view)) && list.hasMore && (
        <p className="mb-3 text-sm text-ink-3">Showing matches from the {list.items.length} newest leads. Load more to look further back.</p>
      )}
      <QueryBoundary label="leads" query={pagedBoundaryQuery(list)}>
        {shown.length === 0 ? (
          <Card className="space-y-3">
            {searching && list.items.length > 0 ? (
              <>
                <p className="text-[15px] text-ink-2">{filteredEmptySentence}</p>
                <Button onClick={() => setQuery('')}>Clear search</Button>
              </>
            ) : counts?.all === 0 && !broadcastId ? (
              <>
                <p className="text-[15px] text-ink-2">{shopEmptySentence}</p>
                {can('createLead') && (
                  <Button variant="primary" icon={<Plus size={16} />} onClick={() => go('lead-create')}>
                    Add a lead by hand
                  </Button>
                )}
              </>
            ) : (
              <>
                <p className="text-[15px] text-ink-2">{viewEmptySentence(view)}</p>
                {view !== 'all' && counts !== undefined && counts.all > 0 && <Button onClick={() => setView('all')}>See all leads</Button>}
              </>
            )}
          </Card>
        ) : (
          <ul className="space-y-3">
            {shown.map((l) => (
              <li key={l.leadId}>
                <LeadRowCard lead={l} nowMs={nowMs} onOpen={() => open(l)} />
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
      <Disclosure variant="inline" title="How leads arrive" className="mt-8">
        <div className="space-y-3 text-sm text-ink-2">
          <p>A message we cannot read still becomes a lead, flagged in red. It is never thrown away. The clock just starts ticking on it like any other.</p>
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
        </div>
      </Disclosure>
      {selected && <LeadDrawer key={selected} leadId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
