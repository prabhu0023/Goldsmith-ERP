/**
 * Pure text helpers for mail (Gmail lead automation, design 2.3, 2.8, 2.9): the new text of a reply
 * without the quoted history, the customer's phone as written in the text, and whether two
 * addresses are the same mailbox. No database, no network.
 */
const WROTE_LINE = /^On\s.*\bwrote:\s*$/i;
const WROTE_TAIL = /\bwrote:\s*$/i;
const ORIGINAL_MESSAGE = /^-{2,}\s*Original Message\s*-{2,}\s*$/i;
/** A mail client wraps "On <date>, <name> <address> wrote:" over at most two lines. */
const WROTE_WRAP_MAX = 200;
/**
 * The text a sender wrote new: everything before the first "On ... wrote:" line or
 * "-----Original Message-----" line, without lines that start with ">". Trimmed; empty when nothing is left.
 */
export function stripQuotedReply(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const kept: string[] = [];
  for (const [i, line] of lines.entries()) {
    const trimmed = line.trim();
    const wrapped = /^On\s/i.test(trimmed) && trimmed.length < WROTE_WRAP_MAX && WROTE_TAIL.test((lines[i + 1] ?? '').trim());
    if (WROTE_LINE.test(trimmed) || wrapped || ORIGINAL_MESSAGE.test(trimmed)) break;
    if (trimmed.startsWith('>')) continue;
    kept.push(line);
  }
  return kept.join('\n').trim();
}
const INDIAN_MOBILE = /(?<![0-9])(?:\+?91[\s-]?)?([6-9]\d{4})[\s-]?(\d{5})(?![0-9])/;
/** The first Indian mobile number in the text as "91" and ten digits, or null. Landlines and longer digit runs do not match. */
export function extractPhone(text: string): string | null {
  const m = INDIAN_MOBILE.exec(text);
  return m ? `91${m[1]}${m[2]}` : null;
}
const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);
/**
 * An address in its comparable form: lower case; for gmail.com and googlemail.com also without dots
 * and a "+tag" in the local part.
 */
function canonicalAddress(address: string): string {
  const lower = address.trim().toLowerCase();
  const at = lower.lastIndexOf('@');
  if (at < 0) return lower;
  const local = lower.slice(0, at);
  const domain = lower.slice(at + 1);
  if (!GMAIL_DOMAINS.has(domain)) return lower;
  return `${local.split('+')[0].replaceAll('.', '')}@gmail.com`;
}
/** True when both addresses reach the same mailbox. */
export const sameMailbox = (a: string, b: string): boolean => canonicalAddress(a) === canonicalAddress(b);
