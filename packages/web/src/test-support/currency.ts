/**
 * The currency checker behind the "no currency while pricing is off" sweep (EP-40-S10). It reads
 * rendered markup and names the first rupee sign, "Rs", "INR" or rupee-grouped figure (lakh style,
 * 1,23,456) it finds. The rupee sign is written as an escape so no source file but ValueSlot holds
 * the character itself (the source guard in components/currency-sweep.test.tsx).
 */
const RUPEE_SIGN = /\u20B9|&#(?:8377|x20b9);/i;
const RS_WORD = /\bRs\b\.?/;
const INR_WORD = /\bINR\b/;
/** Lakh grouping: at least one two-digit group before the last three digits, e.g. 1,23,456 or 12,34,567.50. */
const LAKH_FIGURE = /\b\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?\b/;
const CONTEXT = 24;
/** The offending text (the match and a little around it), or null when the markup shows no currency. */
export function findCurrency(html: string): string | null {
  for (const pattern of [RUPEE_SIGN, RS_WORD, INR_WORD, LAKH_FIGURE]) {
    const hit = pattern.exec(html);
    if (hit) return html.slice(Math.max(0, hit.index - CONTEXT), hit.index + hit[0].length + CONTEXT);
  }
  return null;
}
/** The failure message for a leak: it names the route and the identity. */
export const describeLeak = (route: string, identity: string, found: string): string =>
  `Currency shown with pricing off: route "${route}" as ${identity} rendered "${found}"`;
