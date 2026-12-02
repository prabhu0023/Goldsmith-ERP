/**
 * WhatsApp from configuration (EP-12-S1): WHATSAPP_DELIVERY_MODE picks the parts.
 *   - whatsapp: the Meta Cloud API provider, EP-11 notices sent through the outbound service
 *     (never the stub), and the webhook settings;
 *   - stub: the development provider, and EP-11's StubWhatsAppSender for notices as before;
 *   - disabled: no provider, and every notice send fails (reported by EP-11).
 */
import type pg from 'pg';
import type { Config, WhatsAppMode } from '../config.js';
import { disabledWhatsAppSender, StubWhatsAppSender, type WhatsAppSender } from '../notifications/whatsapp-sender.js';
import type { Clock } from '../pipeline/server-clock.js';
import { metaCloudProvider } from './meta-cloud-provider.js';
import { type OutboundDeps, type OutboundFailure, whatsAppNotificationSender } from './outbound.js';
import type { WhatsAppProvider } from './provider.js';
import { StubWhatsAppProvider } from './stub-provider.js';
export interface WhatsAppWebhookSettings {
  appSecret: string;
  verifyToken: string;
  optOutKeywords: string[];
}
export interface WhatsAppSetup {
  mode: WhatsAppMode;
  provider?: WhatsAppProvider;
  /** EP-11's sender for whatsapp notices. */
  notifySender: WhatsAppSender;
  /** The outbound service's dependencies; whatsapp mode with a database only. */
  outbound?: OutboundDeps;
  webhook?: WhatsAppWebhookSettings;
}
export interface WhatsAppSetupDeps {
  pool?: pg.Pool;
  clock: Clock;
  log?: (line: string) => void;
  reportFailure?: (failure: OutboundFailure) => void | Promise<void>;
}
export function whatsAppFromConfig(config: Config, deps: WhatsAppSetupDeps): WhatsAppSetup {
  const log = deps.log ?? console.log;
  if (config.whatsappMode === 'whatsapp' && config.whatsapp) {
    const w = config.whatsapp;
    const provider = metaCloudProvider({ accessToken: w.accessToken, businessAccountId: w.businessAccountId, apiBaseUrl: w.apiBaseUrl, log });
    const outbound: OutboundDeps | undefined = deps.pool
      ? { pool: deps.pool, provider, clock: deps.clock, defaultSenderRef: w.phoneNumberId, log, reportFailure: deps.reportFailure }
      : undefined;
    return {
      mode: 'whatsapp',
      provider,
      notifySender: outbound ? whatsAppNotificationSender(outbound) : disabledWhatsAppSender,
      outbound,
      webhook: { appSecret: w.appSecret, verifyToken: w.verifyToken, optOutKeywords: w.optOutKeywords },
    };
  }
  if (config.whatsappMode === 'stub') {
    return { mode: 'stub', provider: new StubWhatsAppProvider(log), notifySender: new StubWhatsAppSender(log) };
  }
  return { mode: 'disabled', notifySender: disabledWhatsAppSender };
}
