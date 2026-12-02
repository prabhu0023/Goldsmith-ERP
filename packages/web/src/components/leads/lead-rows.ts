import type { OperationInput, OperationResult } from '@goldsmith/shared';
import type { ItemRow } from './ItemsEditor';
/** One inbox row as the server sends it (listLeads). */
export type LeadRow = OperationResult<'listLeads'>['items'][number];
/** The three tab totals of the inbox. */
export type LeadCounts = OperationResult<'listLeads'>['counts'];
/** One lead as the drawer reads it (readLead). */
export type LeadDetail = OperationResult<'readLead'>['lead'];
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
