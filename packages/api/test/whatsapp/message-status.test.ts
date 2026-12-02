/**
 * Read Message status (readWhatsAppMessageStatus, EP-12-S9 read side): the owner reads any
 * message, staff only a broadcast send they asked for, never the phone or the values; an unknown
 * code answers not_found. Receipts that move the status are FEAT-002 (receipts.test.ts).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { manualClock } from '../jobs/job-test-helpers.js';
import { sendTemplateMessage } from '../../src/whatsapp/outbound.js';
import { describeDb } from '../db/db-test-helpers.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { FakeWhatsAppProvider } from './fake-provider.js';
import { addSenders, addTemplate, addWaCustomer, DEFAULT_SENDER_REF } from './whatsapp-test-helpers.js';
describeDb('EP-12 readWhatsAppMessageStatus', () => {
  let h: UsersHarness;
  const fake = new FakeWhatsAppProvider();
  let broadcastCode = '';
  let alertCode = '';
  beforeAll(async () => {
    h = await startUsersHarness({ whatsapp: { provider: fake } });
    await addSenders(h.pool, h.shop);
    await addTemplate(h.pool, h.shop, { name: 'vip_bridal', purpose: 'broadcast', body: 'Our new bridal collection is in, {{1}}.' }, fake);
    await addTemplate(h.pool, h.shop, { name: 'jgd_lead_late', body: '{{1}} ({{2}}) passed its {{3}}-hour timer' }, fake);
    const priya = await addWaCustomer(h.pool, h.shop, { name: 'Priya Malhotra', phone: '+919800000801', optedIn: true });
    const deps = { pool: h.pool, provider: fake, clock: manualClock('2026-12-01T05:30:00.000Z'), defaultSenderRef: DEFAULT_SENDER_REF, log: () => {} };
    const broadcast = await sendTemplateMessage(deps, h.shop, {
      templateName: 'vip_bridal',
      recipient: { type: 'customer', id: priya.id },
      params: ['Priya'],
      source: { kind: 'broadcast', id: 'BC-2026-0007', requestedByUserId: h.userId },
    });
    const alert = await sendTemplateMessage(deps, h.shop, {
      templateName: 'jgd_lead_late',
      recipient: { type: 'user', id: h.ownerId },
      params: ['Bridal set', 'LD-2026-214', '4'],
      source: { kind: 'notification', id: 'NT-2026-00044' },
    });
    if (broadcast.status !== 'sent' || alert.status !== 'sent') throw new Error('setup sends failed');
    broadcastCode = broadcast.messageId;
    alertCode = alert.messageId;
  });
  afterAll(async () => {
    await h?.close();
  });
  it('the owner reads a message: status and times, no phone or values', async () => {
    const res = await h.asOwner('readWhatsAppMessageStatus', { id: alertCode });
    expect(res).toEqual({
      status: 200,
      body: {
        ok: true,
        message: {
          id: alertCode,
          templateName: 'jgd_lead_late',
          session: false,
          recipientType: 'user',
          status: 'sent',
          sentAt: '2026-12-01T05:30:00.000Z',
          deliveredAt: null,
          readAt: null,
          failureReason: null,
        },
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('98410');
  });
  it('staff read their own broadcast send; any other message is forbidden', async () => {
    const own = await h.call('readWhatsAppMessageStatus', { id: broadcastCode }, { session: h.session });
    expect(own.status).toBe(200);
    expect(JSON.stringify(own.body)).not.toContain('9800000801');
    const other = await h.call('readWhatsAppMessageStatus', { id: alertCode }, { session: h.session });
    expect(other).toEqual({ status: 403, body: { code: 'forbidden', message: "Only the owner can see this message's status." } });
  });
  it('an unknown code answers not_found', async () => {
    expect((await h.asOwner('readWhatsAppMessageStatus', { id: 'WA-2026-99999' })).body.code).toBe('not_found');
  });
});
