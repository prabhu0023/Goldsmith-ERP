/**
 * WhatsApp (EP-12): the owner's template operations and message status. Sends are internal
 * (outbound.ts); the provider is the one interface of provider.ts.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import type { WhatsAppProvider } from './provider.js';
import { readWhatsAppMessageStatus } from './read-message-status.js';
import { createWhatsAppTemplate, listWhatsAppTemplates } from './templates.js';
/** What createApp takes for WhatsApp; unset fields switch the matching part off. */
export interface WhatsAppAppDeps {
  /** Template registration and the /health whatsapp key; unset when WhatsApp is disabled. */
  provider?: WhatsAppProvider;
}
export function createWhatsAppHandlers({ provider }: { provider?: WhatsAppProvider }): Handlers<typeof contract> {
  return { createWhatsAppTemplate: createWhatsAppTemplate(provider), listWhatsAppTemplates, readWhatsAppMessageStatus };
}
