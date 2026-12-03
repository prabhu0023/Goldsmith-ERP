import type { OperationResult } from '@goldsmith/shared';
/** The lead as the convert screen reads it (readLeadRouting). */
export type RoutingLead = OperationResult<'readLeadRouting'>['lead'];
export type RoutingLine = RoutingLead['lines'][number];
/** One matching piece (listLeadLineMatches). */
export type LineMatch = OperationResult<'listLeadLineMatches'>['items'][number];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The lead's own title up to the first " · ": "Sharma wedding · 2 × haram" reads "Sharma wedding". */
export const titleHead = (title: string): string => title.split(' · ')[0] ?? title;
/** "2 Temple Harams": an "s" when the quantity is above 1 and the name does not already end in "s" (plain rule, FU-EP30-02). */
export function countedName(name: string | null, qty: number | null): string {
  const n = qty ?? 1;
  const label = name ?? 'Item';
  return `${n} ${n > 1 && !/s$/i.test(label) ? `${label}s` : label}`;
}
/** "2 Temple Harams and 1 Kundan Choker"; three or more read "a, b and c". */
export function linesSentence(lines: Pick<RoutingLine, 'name' | 'qty'>[]): string {
  const parts = lines.map((l) => countedName(l.name, l.qty));
  return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}
/** "20 Nov" from a shop date "2026-11-20". */
export function dayMonth(date: string): string {
  const [, month, day] = date.split('-');
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ''}`;
}
/** "Ramesh Sharma · 2 Temple Harams and 1 Kundan Choker · needed by 20 Nov"; a part the lead lacks is left out. */
export function convertSubtitle(lead: Pick<RoutingLead, 'customerName' | 'neededBy' | 'lines'>): string {
  return [lead.customerName, linesSentence(lead.lines), lead.neededBy ? `needed by ${dayMonth(lead.neededBy)}` : null].filter((p): p is string => Boolean(p)).join(' · ');
}
/** "Kundan Choker · Kundan · ×1" */
export const lineTitle = (line: RoutingLine): string => `${line.name ?? 'Item'}${line.style ? ` · ${line.style}` : ''} · ×${line.qty ?? 1}`;
/** The "make it" screen of one line: the order copy form takes the lead code and the zero-based line (EP-30-S5). */
export const makeItParams = (leadId: string, lineNo: number): Record<string, string> => ({ leadId, lineNo: String(lineNo) });
