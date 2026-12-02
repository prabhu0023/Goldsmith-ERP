/**
 * Wish rules (EP-33): occasions and statuses, the message text check (one {name}, English, no
 * price), the customer's first name in the message, the Meta body and template names, the status
 * a delivery receipt moves a wish to, and the queue row lines. Pure functions; the api is the
 * authority.
 */
import { DomainError } from './domain-error.js';
import type { DeliveryStatus } from './notification-rules.js';
import { checkTemplateText } from './whatsapp-rules.js';
export const WISH_OCCASIONS = ['birthday', 'anniversary'] as const;
export type WishOccasion = (typeof WISH_OCCASIONS)[number];
export const WISH_STATUSES = ['queued', 'sent', 'delivered', 'failed'] as const;
export type WishStatus = (typeof WISH_STATUSES)[number];
/** The shop hour (Asia/Kolkata) the daily wishes go out (EP-13, fixed). */
export const WISH_SEND_HOUR = 9;
/** How many WhatsApp numbers can send wishes (EP-33-S9). */
export const WISH_MAX_SENDERS = 2;
export const WISH_MESSAGES = {
  nameOnce: 'The message must contain {name} once.',
  tomorrow: 'This occasion is tomorrow. It can be sent on the day.',
  notDue: (name: string, occasion: WishOccasion) => `${name} has no ${occasion} today, so no wish was sent.`,
  notOptedIn: (name: string) => `${name} is not opted in to WhatsApp, so no wish was sent.`,
  skippedNotOptedIn: 'skipped: not opted in to WhatsApp',
  alreadyWished: 'already wished this year',
  waitingApproval: 'Waiting for WhatsApp approval',
  slotInactive: (slot: number) => `Sender ${slot} is not switched on for wishes.`,
  notConnected: 'WhatsApp is not connected, so the wish was not sent.',
  sendersStale: 'The senders were changed a moment ago. Check and save again.',
  defaultNotActive: 'Choose a default sender that is switched on.',
  quietHours: 'WhatsApp quiet hours run from 21:00 to 09:00, so no wish was sent.',
  noActiveSender: 'No wish sender is switched on, so no wish was sent.',
} as const;
/** Month and day of a YYYY-MM-DD date (a dob or an anniversary). */
export function monthDayOf(isoDate: string): { month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new Error(`Not a date (YYYY-MM-DD): ${JSON.stringify(isoDate)}`);
  return { month: Number(m[2]), day: Number(m[3]) };
}
/** The year a wish counts for: the year of the shop date (YYYY-MM-DD) it is queued on. */
export function occasionYear(shopDate: string): number {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(shopDate);
  if (!m) throw new Error(`Not a date (YYYY-MM-DD): ${JSON.stringify(shopDate)}`);
  return Number(m[1]);
}
/** Refuses a wish message without exactly one {name}, with another placeholder, or with a price. */
export function checkWishText(text: string): void {
  const placeholders = text.match(/\{[^{}]*\}/g) ?? [];
  if (placeholders.length !== 1 || placeholders[0] !== '{name}') throw new DomainError(WISH_MESSAGES.nameOnce);
  checkTemplateText('en', text);
}
/** The first word of a customer's name ("Arjun & Kavya" → "Arjun"). */
export function wishFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
/** The message as the customer reads it. */
export function fillWishName(text: string, customerName: string): string {
  return text.replace('{name}', wishFirstName(customerName));
}
/** The body registered with Meta: {name} becomes the first positional variable. */
export function wishMetaBody(text: string): string {
  return text.replace('{name}', '{{1}}');
}
/** The Meta template name of a version: wish_<occasion> for version 1, then wish_<occasion>_v<n>. */
export function wishProviderTemplateName(occasion: WishOccasion, version: number): string {
  return version === 1 ? `wish_${occasion}` : `wish_${occasion}_v${version}`;
}
/** The wish status a WhatsApp delivery status means; read counts as delivered. */
export function wishStatusOfReceipt(status: DeliveryStatus): WishStatus {
  return status === 'read' ? 'delivered' : status;
}
const WISH_STATUS_ORDER: Record<Exclude<WishStatus, 'failed'>, number> = { queued: 0, sent: 1, delivered: 2 };
/** Whether a wish may move from `from` to `to`: forward only; failed only before delivery; delivered and failed are final. */
export function canAdvanceWishStatus(from: WishStatus, to: WishStatus): boolean {
  if (from === 'failed' || from === 'delivered') return false;
  if (to === 'failed') return true;
  return WISH_STATUS_ORDER[to] > WISH_STATUS_ORDER[from];
}
/** The consent line of a queue row (EP-33-S3). */
export function wishConsentLine(input: { optedIn: boolean; when: 'today' | 'tomorrow'; autoSend: boolean }): string {
  if (!input.optedIn) return 'not opted in to WhatsApp · will not auto-send';
  if (!input.autoSend) return 'opted in · auto-send is off';
  return input.when === 'today'
    ? 'opted in · will auto-send at 9 am unless you send now'
    : 'opted in · scheduled for 9 am tomorrow';
}
/** The group line of a queue row: the group and what the customer has taken home (EP-33-S3). */
export function wishGroupLine(input: { group: string; lastPieceName: string | null; pieceCount: number }): string {
  if (input.pieceCount >= 2) return `${input.group} · ${input.pieceCount} pieces with us`;
  if (input.pieceCount === 1 && input.lastPieceName) return `${input.group} · last took home ${input.lastPieceName}`;
  return input.group;
}
