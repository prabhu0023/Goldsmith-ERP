/**
 * WhatsApp from configuration (EP-12-S1 AC1): whatsapp mode uses the Meta provider and the
 * outbound sender for notices, never the development stub; stub mode keeps EP-11's stub; off in
 * production without the mode.
 */
import type pg from 'pg';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { disabledWhatsAppSender, StubWhatsAppSender } from '../../src/notifications/whatsapp-sender.js';
import { fixedClock } from '../../src/pipeline/server-clock.js';
import { StubWhatsAppProvider } from '../../src/whatsapp/stub-provider.js';
import { whatsAppFromConfig } from '../../src/whatsapp/whatsapp-config.js';
const base = {
  APP_URL: 'http://localhost:3000',
  SESSION_SECRET: 'test-only-session-secret-0123456789abcdef',
};
const meta = {
  WHATSAPP_DELIVERY_MODE: 'whatsapp',
  WHATSAPP_BUSINESS_ACCOUNT_ID: 'fake-waba-1',
  WHATSAPP_PHONE_NUMBER_ID: 'fake-pn-1',
  WHATSAPP_ACCESS_TOKEN: 'fake-token-1',
  WHATSAPP_APP_SECRET: 'fake-secret-1',
  WHATSAPP_VERIFY_TOKEN: 'fake-verify-1',
  WHATSAPP_SENDERS: 'Sanjay Seth|+919841033333|fake-pn-1',
  // Never reached by this test; a send would go to this closed local port, not Meta.
  WHATSAPP_API_BASE_URL: 'http://127.0.0.1:1/v21.0',
};
const clock = fixedClock(new Date('2026-12-01T06:00:00Z'));
const pool = {} as pg.Pool;
describe('whatsAppFromConfig (EP-12-S1)', () => {
  it('AC1: staging in whatsapp mode uses the Meta provider and the outbound sender, not the stub', () => {
    const setup = whatsAppFromConfig(loadConfig({ ...base, APP_ENV: 'staging', ...meta }), { pool, clock, log: () => {} });
    expect(setup.mode).toBe('whatsapp');
    expect(setup.provider).toBeDefined();
    expect(setup.provider).not.toBeInstanceOf(StubWhatsAppProvider);
    expect(setup.notifySender).not.toBeInstanceOf(StubWhatsAppSender);
    expect(setup.notifySender).not.toBe(disabledWhatsAppSender);
    expect(setup.outbound?.defaultSenderRef).toBe('fake-pn-1');
    expect(setup.webhook).toEqual({ appSecret: 'fake-secret-1', verifyToken: 'fake-verify-1', optOutKeywords: ['STOP'] });
  });
  it('stub mode keeps the EP-11 stub for notices and a development provider', () => {
    const setup = whatsAppFromConfig(loadConfig({ ...base, APP_ENV: 'development' }), { pool, clock, log: () => {} });
    expect(setup.mode).toBe('stub');
    expect(setup.provider).toBeInstanceOf(StubWhatsAppProvider);
    expect(setup.notifySender).toBeInstanceOf(StubWhatsAppSender);
    expect(setup.webhook).toBeUndefined();
  });
  it('production without the mode has no provider and every notice send fails', async () => {
    const setup = whatsAppFromConfig(loadConfig({ ...base, APP_ENV: 'production' }), { pool, clock, log: () => {} });
    expect(setup.mode).toBe('disabled');
    expect(setup.provider).toBeUndefined();
    expect(setup.notifySender).toBe(disabledWhatsAppSender);
    await expect(setup.notifySender.send({ to: '+919841033333', templateRef: 'jgd_lead_late', variables: {}, text: 'x' })).rejects.toThrow(
      'WhatsApp is not connected',
    );
  });
});
