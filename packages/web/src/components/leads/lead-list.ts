import type { LeadSource } from '@goldsmith/shared';
import type { LeadCounts, LeadRow, LeadTab } from './lead-rows';
import { firstName } from './util';
/** A needs-a-glance lead younger than this many hours carries the "New" chip. */
export const NEW_WITHIN_H = 3;
const MIN_MS = 60_000;
const H_MS = 3_600_000;
/** "New": still unseen and arrived under three hours ago by the server clock. A future arrival time counts as age 0. */
export function isNewLead(row: Pick<LeadRow, 'state' | 'arrivedAt'>, nowMs: number): boolean {
  if (row.state !== 'needs_glance' || row.arrivedAt === null) return false;
  const age = Math.max(0, nowMs - Date.parse(row.arrivedAt));
  return age < NEW_WITHIN_H * H_MS;
}
/** "just now", "20 min ago", "2 h ago", "3 d ago"; empty when there is no arrival time. */
export function agoShort(arrivedAt: string | null, nowMs: number): string {
  if (arrivedAt === null) return '';
  const age = Math.max(0, nowMs - Date.parse(arrivedAt));
  if (age < MIN_MS) return 'just now';
  if (age < H_MS) return `${Math.floor(age / MIN_MS)} min ago`;
  if (age < 24 * H_MS) return `${Math.floor(age / H_MS)} h ago`;
  return `${Math.floor(age / (24 * H_MS))} d ago`;
}
export const isLate = (row: Pick<LeadRow, 'sla'>): boolean => row.sla?.phase === 'late';
/** Late, or still waiting for a first look: the rows whose button is the gold one. */
export const urgentRow = (row: Pick<LeadRow, 'sla' | 'state'>): boolean => isLate(row) || row.state === 'needs_glance';
export type ChipTone = 'stop' | 'wait' | 'live' | 'closed';
/** The one label a row shows. Red first (cannot read, late), then what is waiting, then the state. */
export function rowChip(row: Pick<LeadRow, 'state' | 'confidence' | 'sla' | 'arrivedAt'>, nowMs: number): { tone: ChipTone; label: string } {
  const glance = row.state === 'needs_glance';
  if (glance && row.confidence === 'unreadable') return { tone: 'stop', label: 'Please check' };
  if (isLate(row)) return { tone: 'stop', label: 'Late' };
  if (glance && row.confidence === 'unsure') return { tone: 'wait', label: 'Check fields' };
  if (glance && isNewLead(row, nowMs)) return { tone: 'wait', label: 'New' };
  if (glance) return { tone: 'wait', label: 'Needs a look' };
  if (row.state === 'opened') return { tone: 'wait', label: 'Opened' };
  if (row.state === 'being_worked') return { tone: 'live', label: 'Being worked' };
  if (row.state === 'converted') return { tone: 'closed', label: 'Done' };
  return { tone: 'closed', label: 'Lost' };
}
/** The button's one word. A lead that needs a glance opens lead-review, any other the drawer. */
export function primaryLabel(row: Pick<LeadRow, 'state' | 'confidence'>): string {
  if (row.state === 'needs_glance') return row.confidence === 'unreadable' ? 'Read' : row.confidence === 'unsure' ? 'Check' : 'Open';
  return row.state === 'converted' || row.state === 'lost' ? 'View' : 'Open';
}
export const SOURCE_SHORT: Record<LeadSource, string> = { whatsapp: 'WhatsApp', email: 'Email', counter: 'Counter' };
/** "27 min ago · WhatsApp", with who took it once someone has: "1 d ago · Counter · Rajesh". */
export function metaLine(row: Pick<LeadRow, 'arrivedAt' | 'source' | 'state' | 'takenByName'>, nowMs: number): string {
  const taker = (row.state === 'opened' || row.state === 'being_worked') && row.takenByName ? firstName(row.takenByName) : null;
  return [agoShort(row.arrivedAt, nowMs), SOURCE_SHORT[row.source], taker].filter(Boolean).join(' · ');
}
/** The one "Show" choice of the page. */
export type LeadView = 'all' | 'glance' | 'late' | 'worked' | 'done' | LeadSource;
export const LEAD_VIEWS: { id: LeadView; label: string }[] = [
  { id: 'all', label: 'All leads' },
  { id: 'glance', label: 'Needs me now' },
  { id: 'late', label: 'Late' },
  { id: 'worked', label: 'Being worked' },
  { id: 'done', label: 'Done' },
];
export const SOURCE_VIEWS: { id: LeadView; label: string }[] = [
  { id: 'whatsapp', label: 'From WhatsApp' },
  { id: 'email', label: 'From email' },
  { id: 'counter', label: 'At the counter' },
];
/** The server list a view reads: the two tabs it matches, else every lead. */
export const viewTab = (view: LeadView): LeadTab => (view === 'glance' || view === 'worked' ? view : 'all');
/** True when the view picks rows out of the loaded ones, so older pages may hold more. */
export const viewFiltersLoaded = (view: LeadView): boolean => viewTab(view) === 'all' && view !== 'all';
/** "Needs me now (11)"; Done is every lead not waiting and not being worked. No count where the server gives none. */
export function viewLabel(view: LeadView, counts: LeadCounts | undefined): string {
  const label = [...LEAD_VIEWS, ...SOURCE_VIEWS].find((v) => v.id === view)?.label ?? view;
  if (!counts) return label;
  const n = view === 'all' ? counts.all : view === 'glance' ? counts.glance : view === 'worked' ? counts.worked : view === 'done' ? counts.all - counts.glance - counts.worked : null;
  return n === null ? label : `${label} (${n})`;
}
const inView = (r: LeadRow, view: LeadView): boolean => {
  if (view === 'late') return isLate(r);
  if (view === 'done') return r.state === 'converted' || r.state === 'lost';
  if (view === 'whatsapp' || view === 'email' || view === 'counter') return r.source === view;
  return true;
};
/** The loaded rows in the view whose title or lead number holds the query (case-insensitive). */
export function filterLeads(rows: LeadRow[], { query, view }: { query: string; view: LeadView }): LeadRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => inView(r, view) && (q === '' || r.title.toLowerCase().includes(q) || r.leadId.toLowerCase().includes(q)));
}
export const filteredEmptySentence = 'No leads match your search.';
export const shopEmptySentence = 'No leads yet. Messages that arrive by WhatsApp or email appear here.';
export const viewEmptySentence = (view: LeadView): string =>
  view === 'glance' ? 'Nothing needs you now. Every lead has been looked at.' : 'No leads here.';
