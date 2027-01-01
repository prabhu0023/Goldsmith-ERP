/**
 * Transport gates (Gmail lead automation, design 2.7 step 1, FR5, FR10): facts about the mail that
 * rule it out before the thread check and the classifier. Pure. The verdict is a reason code, never
 * message content.
 */
import { sameMailbox } from './mail-text.js';
import type { InboundMail } from './mailbox-source.js';
export type GateReason = 'self' | 'label' | 'automated' | 'no_sender';
const IGNORED_LABELS = new Set([
  'SENT',
  'DRAFT',
  'SPAM',
  'TRASH',
  'CATEGORY_PROMOTIONS',
  'CATEGORY_SOCIAL',
  'CATEGORY_FORUMS',
  'CATEGORY_UPDATES',
]);
const BULK_PRECEDENCE = new Set(['bulk', 'list', 'junk']);
const PRESENT_MEANS_AUTOMATED = ['list-id', 'list-unsubscribe', 'x-autoreply'] as const;
const AUTOMATED_SENDER = /^(no-?reply|mailer-daemon|postmaster)([+._-].*)?$/;
const MAX_ADDRESS = 254;
const ADDRESS_SHAPE = /^[^\s@<>]+@[^\s@<>]+$/;
function automated(mail: InboundMail, address: string): boolean {
  const h = mail.headers;
  const autoSubmitted = h['auto-submitted']?.trim().toLowerCase();
  if (autoSubmitted !== undefined && autoSubmitted !== 'no') return true;
  if (BULK_PRECEDENCE.has(h.precedence?.trim().toLowerCase() ?? '')) return true;
  if (PRESENT_MEANS_AUTOMATED.some((name) => name in h)) return true;
  return AUTOMATED_SENDER.test(address.slice(0, address.lastIndexOf('@')));
}
/** Why the mail is ignored, or null when it may go on to the thread check. */
export function gateVerdict(mail: InboundMail, mailbox: string): GateReason | null {
  const address = mail.from.address?.trim().toLowerCase() ?? '';
  if (address === '' || address.length > MAX_ADDRESS || !ADDRESS_SHAPE.test(address)) return 'no_sender';
  if (sameMailbox(address, mailbox)) return 'self';
  if (mail.labels.some((label) => IGNORED_LABELS.has(label.toUpperCase()))) return 'label';
  if (automated(mail, address)) return 'automated';
  return null;
}
