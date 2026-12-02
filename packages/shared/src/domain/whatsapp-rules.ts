/**
 * WhatsApp rules (EP-12): template purposes and statuses, the v1 template text check (English
 * only, no price), Meta's positional variables, the conversation window and opt-out keywords.
 * Message status reuses DELIVERY_STATUSES and canAdvanceStatus from notification-rules.ts.
 * Pure functions; the api is the authority.
 */
import { DomainError } from './domain-error.js';
/** What a template is for (EP-12-S2). There is no sign-in template (D4). */
export const TEMPLATE_PURPOSES = ['edit_token', 'alert', 'wish', 'broadcast', 'catalogue'] as const;
export type TemplatePurpose = (typeof TEMPLATE_PURPOSES)[number];
/** A template's approval status; it changes only from provider status updates. */
export const TEMPLATE_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];
/** Who a message goes to: a person with an account, or a customer (consent checked at send). */
export const RECIPIENT_TYPES = ['user', 'customer'] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];
/** Meta's customer-service window: hours a session message may follow the customer's message. */
export const WHATSAPP_WINDOW_HOURS = 24;
export const TEMPLATE_TEXT_REFUSED = 'WhatsApp templates in v1 are English only and carry no price.';
const PRICE_PATTERN = /₹|\bRs\.?\s*\d|\bINR\b|\brupees?\b|\bprice\b/i;
/** Whether text carries a price or rupee amount (EP-42 owns prices). */
export const holdsPrice = (text: string): boolean => PRICE_PATTERN.test(text);
/** The number of variables a Meta body needs: the highest `{{n}}`, 0 when none. */
export function templateVariableCount(body: string): number {
  let highest = 0;
  for (const m of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) highest = Math.max(highest, Number(m[1]));
  return highest;
}
/** Refuses a template that is not English or holds a price (EP-12-S2 AC5). */
export function checkTemplateText(language: string, body: string): void {
  if (language !== 'en' || holdsPrice(body)) throw new DomainError(TEMPLATE_TEXT_REFUSED);
}
/** Whether a message is an opt-out: the whole text, trimmed, equals a keyword, any case. */
export function isOptOutKeyword(text: string, keywords: readonly string[]): boolean {
  const said = text.trim().toLowerCase();
  return said !== '' && keywords.some((k) => k.trim().toLowerCase() === said);
}
/** When the conversation window opened by a message received at `receivedAt` (epoch ms) ends. */
export const windowEndsAt = (receivedAt: number): number => receivedAt + WHATSAPP_WINDOW_HOURS * 60 * 60 * 1000;
/** Meta's template category: the edit token is an authentication template (EP-12-S2 rule). */
export function metaTemplateCategory(purpose: TemplatePurpose): 'AUTHENTICATION' | 'UTILITY' | 'MARKETING' {
  if (purpose === 'edit_token') return 'AUTHENTICATION';
  if (purpose === 'alert') return 'UTILITY';
  return 'MARKETING';
}
