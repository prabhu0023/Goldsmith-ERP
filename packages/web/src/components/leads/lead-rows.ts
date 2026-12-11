import { formatShopTime, type OperationInput, type OperationResult, shopDate } from '@goldsmith/shared';
import { blankRow, type ItemRow } from './ItemsEditor';
/** One inbox row as the server sends it (listLeads). */
export type LeadRow = OperationResult<'listLeads'>['items'][number];
/** The three tab totals of the inbox. */
export type LeadCounts = OperationResult<'listLeads'>['counts'];
/** One lead as the drawer and lead-review read it (readLead). */
export type LeadDetail = OperationResult<'readLead'>['lead'];
/** One field the system read, with the server's "sure" / "check this" (EP-29-S8). */
export type LeadField = LeadDetail['fields'][number];
export type LeadTab = OperationInput<'listLeads'>['tab'];
/** The inbox tabs in order, "Needs a glance" first (EP-28-S7 AC1). */
export const LEAD_TAB_LABELS: { id: LeadTab; label: string }[] = [
  { id: 'glance', label: 'Needs a glance' },
  { id: 'worked', label: 'Being worked' },
  { id: 'all', label: 'All' },
];
/** "Needs a glance · 3"; the bare label while the counts are not in yet. */
export function tabLabel(tab: LeadTab, counts: LeadCounts | undefined): string {
  const label = LEAD_TAB_LABELS.find((t) => t.id === tab)?.label ?? tab;
  return counts ? `${label} · ${counts[tab]}` : label;
}
/**
 * What an empty tab says: "Needs a glance" has the story's sentence (EP-28-S7 AC5); the other tabs
 * hold leads that were looked at, so they say only that the list is empty.
 */
export const emptyTabSentence = (tab: LeadTab): string =>
  tab === 'glance' ? 'Nothing here. Every lead has been looked at.' : 'No leads in this list.';
/** The SLA label to show: only while the clock runs or has passed (EP-28-S6 AC1, S10 AC5). Text comes from the server. */
export function slaLine(row: Pick<LeadRow, 'sla'>): { label: string; late: boolean } | null {
  if (!row.sla || (row.sla.phase !== 'running' && row.sla.phase !== 'late')) return null;
  return { label: row.sla.label, late: row.sla.phase === 'late' };
}
/** "Mark lost" is offered while the lead is still open; a converted or lost lead keeps its state (EP-28-S11). */
export const canMarkLost = (state: LeadRow['state']): boolean => state !== 'converted' && state !== 'lost';
/** The convert screen is offered once the lead has been looked at and until it is lost (EP-30-S3). */
export const canConvert = (state: LeadRow['state']): boolean => state === 'opened' || state === 'being_worked' || state === 'converted';
/** The convert button's words: a converted lead is looked at, not converted again. */
export const convertLabel = (state: LeadRow['state']): string => (state === 'converted' ? 'View routing' : state === 'being_worked' ? 'Continue converting' : 'Convert this lead');
/** "45.5000 g" from the server's four-decimal string; empty when no weight was given (EP-28-S3 AC4, AC5). */
export const weightLabel = (approxWeightG: string | null): string => (approxWeightG === null ? '' : `${approxWeightG} g`);
/** True once the typed phone has 10 or more digits, the point where the form asks for a known customer (EP-28-S5 AC3). */
export const phoneReadyForMatch = (phone: string): boolean => phone.replace(/\D/g, '').length >= 10;
/** An empty "Who is it?" takes the matched customer's name; a typed name is never replaced (EP-28-S5 AC1). */
export const nameAfterMatch = (name: string, customer: { name: string } | null | undefined): string =>
  customer && name.trim() === '' ? customer.name : name;
/** What staff type on the lead-create form, as text. */
export interface LeadForm {
  customerName: string;
  phone: string;
  rows: ItemRow[];
  note: string;
  neededBy: string;
}
/**
 * The input of createLead, and the row key of each sent line so a refusal on `items.N.…` lands on
 * the right row. Blank rows are dropped; everything else goes as typed for the server to check:
 * weights as the typed decimal string, never a float (EP-28-S3).
 */
export function leadFormInput(form: LeadForm, attachmentFileIds: string[]): { input: OperationInput<'createLead'>; rowKeys: string[] } {
  const sent = form.rows.filter((r) => r.name.trim() !== '' || r.style.trim() !== '' || r.weight.trim() !== '');
  return {
    input: {
      customerName: form.customerName,
      ...(form.phone.trim() ? { phone: form.phone } : {}),
      items: sent.map((r) => ({
        name: r.name,
        ...(r.style.trim() ? { style: r.style } : {}),
        qty: Number(r.qty.trim()),
        approxWeightG: r.weight.trim() === '' ? null : r.weight.trim(),
      })),
      neededBy: form.neededBy.trim() === '' ? null : form.neededBy.trim(),
      ...(form.note.trim() ? { note: form.note } : {}),
      ...(attachmentFileIds.length > 0 ? { attachmentFileIds } : {}),
    },
    rowKeys: sent.map((r) => r.key),
  };
}
type Refusal = { code: string; message: string; field?: string };
/** Where a createLead refusal is shown. */
export interface LeadRefusalPlace {
  /** Per item row key and column: `<key>.qty`, `<key>.weight`, `<key>.name`. */
  rows: Record<string, string>;
  neededBy?: string;
  photo?: string;
  /** Anything else: one sentence beside the button. */
  notice?: string;
}
const ROW_FIELD: Record<string, string> = { qty: 'qty', approxWeightG: 'weight', name: 'name', style: 'style' };
/**
 * A refusal of createLead on its field when the server names one the form shows (`neededBy`,
 * `items.N.qty`, `items.N.approxWeightG`, `attachmentFileIds`), else as one sentence beside the
 * button. What was typed is never touched.
 */
export function leadRefusal(refusal: Refusal | null, rowKeys: string[]): LeadRefusalPlace {
  if (!refusal) return { rows: {} };
  if (refusal.code === 'validation' && refusal.field) {
    if (refusal.field === 'neededBy') return { rows: {}, neededBy: refusal.message };
    if (refusal.field.startsWith('attachmentFileIds')) return { rows: {}, photo: refusal.message };
    const m = /^items\.(\d+)\.(\w+)$/.exec(refusal.field);
    const key = m ? rowKeys[Number(m[1])] : undefined;
    const column = m ? ROW_FIELD[m[2] ?? ''] : undefined;
    if (key && column) return { rows: { [`${key}.${column}`]: refusal.message } };
  }
  return { rows: {}, notice: refusal.message };
}

/** A needs-a-glance row opens lead-review to be checked and kept; any other row opens the drawer (EP-29-S8). */
export const opensReview = (row: Pick<LeadRow, 'state'>): boolean => row.state === 'needs_glance';
/** What staff check on lead-review, as text. */
export type ReviewForm = Omit<LeadForm, 'note'>;
/** The review form filled with what the server holds: weights as its four-decimal strings. */
export function reviewForm(lead: LeadDetail): ReviewForm {
  const rows = lead.items.map((i) => ({
    ...blankRow(),
    name: i.name ?? '',
    style: i.style ?? '',
    qty: String(i.qty ?? 1),
    weight: i.approxWeightG ?? '',
  }));
  return { customerName: lead.customerName ?? '', phone: lead.phone ?? '', rows: rows.length > 0 ? rows : [blankRow()], neededBy: lead.neededBy ?? '' };
}
/**
 * The input of confirmLead: the whole form as typed at the version the screen read, blank lines
 * dropped, weights as typed decimal strings. The server gives every refusal sentence (EP-29-S9).
 */
export function keepInput(lead: Pick<LeadDetail, 'leadId' | 'version'>, form: ReviewForm): OperationInput<'confirmLead'> {
  const { input } = leadFormInput({ ...form, note: '' }, []);
  return {
    leadId: lead.leadId,
    version: lead.version,
    customerName: form.customerName,
    phone: form.phone,
    neededBy: input.neededBy ?? null,
    items: input.items,
  };
}
/** The header chip of lead-review: "Please check", "2 fields to confirm" or "Read cleanly". */
export function reviewChip(lead: Pick<LeadDetail, 'confidence' | 'fields'>): { tone: 'stop' | 'wait' | 'live'; label: string } {
  if (lead.confidence === 'unreadable') return { tone: 'stop', label: 'Please check' };
  const n = lead.fields.filter((f) => f.flagged).length;
  if (lead.confidence === 'unsure') return { tone: 'wait', label: `${n} field${n === 1 ? '' : 's'} to confirm` };
  return { tone: 'live', label: 'Read cleanly' };
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "02:14" for a UTC ISO time, read in the shop's time zone (Asia/Kolkata). */
export const shopClock = (iso: string): string => formatShopTime(Date.parse(iso)).slice(11, 16);
/** "received 02:14, today · +91 98401 55504" in shop time; another day reads "20 Nov 2026". */
export function receivedLine(receivedAt: string | null, sender: string | null, today: string): string | null {
  if (receivedAt === null) return null;
  const date = shopDate(Date.parse(receivedAt));
  const [year, month, day] = date.split('-').map(Number);
  const dayLabel = date === today ? 'today' : `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
  return `received ${shopClock(receivedAt)}, ${dayLabel}${sender ? ` · ${sender}` : ''}`;
}
/** "Sent 2 times · last at 02:17" when more than one copy arrived (EP-29-S12 AC4). */
export const copiesLine = (copies: LeadDetail['copies']): string | null =>
  copies === null ? null : `Sent ${copies.count} times · last at ${shopClock(copies.lastAt)}`;
