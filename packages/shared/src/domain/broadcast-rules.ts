/**
 * Broadcast rules (EP-34): statuses, the audiences, the sentences the broadcast screens and
 * operations show, the message text check ({name} is the only placeholder, no price) and the
 * first name put into a message. Preview and send fill {name} with the same function, so they
 * agree. Pure functions; the api is the authority.
 */
import { CUSTOMER_GROUPS } from './customer-rules.js';
import { DomainError } from './domain-error.js';
import { checkTemplateText } from './whatsapp-rules.js';
import { wishFirstName } from './wish-rules.js';

export const BROADCAST_STATUSES = ['draft', 'scheduled', 'sending', 'sent', 'failed'] as const;
export type BroadcastStatus = (typeof BROADCAST_STATUSES)[number];
export const RECIPIENT_STATUSES = ['queued', 'sent', 'delivered', 'read', 'failed', 'skipped'] as const;
export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number];
/** Who a broadcast can go to: everyone, or one of the four stored customer groups. */
export const AUDIENCES = ['All', ...CUSTOMER_GROUPS] as const;
export type Audience = (typeof AUDIENCES)[number];
/** Days a public showcase link stays open (G9: fixed, not a setting). */
export const SHOWCASE_LINK_DAYS = 14;
/** The name of the shop's business account as the preview shows it. */
export const BROADCAST_SENDER_NAME = 'Jai Gulab Dev Jewellers';
/** The name the preview uses when nobody in the audience can receive the message. */
export const BROADCAST_PLACEHOLDER_NAME = 'Customer';

export const BROADCAST_MESSAGES = {
  writeMessage: 'Write the message.',
  notInStock: (tag: string) => `${tag} is not in stock, so it cannot be shown.`,
  nobodyOptedIn: 'Nobody opted-in is in that audience.',
  quietHours: 'WhatsApp quiet hours run from 21:00 to 09:00, so no broadcast was sent.',
  waitingApproval: 'Waiting for WhatsApp approval',
  approved: 'Approved by WhatsApp',
  alreadySent: 'This broadcast was already sent.',
  pickFuture: 'Pick a time in the future.',
  notOptedIn: (name: string) => `${name} is not opted in to WhatsApp, so nothing was sent.`,
  noneInStock: 'None of these pieces are in stock now.',
  showcaseGone: 'This showcase is no longer available.',
  placeholder: 'Only {name} can be used as a placeholder in the message.',
} as const;

/** Refuses a message with a placeholder other than {name}, or with a price or rupee text. */
export function checkBroadcastText(text: string): void {
  const placeholders = text.match(/\{[^{}]*\}/g) ?? [];
  if (placeholders.some((p) => p !== '{name}')) throw new DomainError(BROADCAST_MESSAGES.placeholder);
  checkTemplateText('en', text);
}

/** The message as the customer reads it: every {name} becomes the first word of the customer's name. */
export function fillBroadcastName(text: string, customerName: string): string {
  const first = wishFirstName(customerName);
  return text.replaceAll('{name}', () => first);
}
