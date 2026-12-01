/** The WhatsApp opt-out reply (EP-39-S5) and the consent check at send time (EP-39-S6), at function level. */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DEFAULT_WHATSAPP_OPT_OUT_WORDS } from '../../src/config.js';
import { consentAtSend, type OptOutReply, recordOptOutReply } from '../../src/customers/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addCustomer, auditCount, type CustomersHarness, customerAudit, customerRow, startCustomersHarness } from './customer-test-helpers.js';

describeDb('WhatsApp opt-out reply and consent at send time (EP-39-S5, S6)', () => {
  let h: CustomersHarness;
  beforeAll(async () => {
    h = await startCustomersHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  const inTx = async <T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> => {
    const client = await h.pool.connect();
    try {
      await client.query('begin');
      const result = await fn(client);
      await client.query('commit');
      return result;
    } catch (err) {
      await client.query('rollback');
      throw err;
    } finally {
      client.release();
    }
  };
  const reply = (over: Partial<OptOutReply>): OptOutReply => ({
    fromPhone: '+91 98840 21107',
    text: 'STOP',
    messageId: 'wamid.STOP-1',
    at: SERVER_NOW,
    words: DEFAULT_WHATSAPP_OPT_OUT_WORDS,
    ...over,
  });
  const receive = (over: Partial<OptOutReply>) => inTx((client) => recordOptOutReply(client, h.shop, reply(over)));
  const ledger = async (customerId: string) =>
    (
      await h.pool.query(
        `select kind, source, channel, recorded_by, evidence_ref, at from consent_events
          where shop_id = $1 and customer_id = $2 order by at, seq`,
        [h.shop.shopId, customerId],
      )
    ).rows;
  const eventCount = async () =>
    (await h.pool.query<{ n: number }>('select count(*)::int as n from consent_events where shop_id = $1', [h.shop.shopId])).rows[0].n;

  it('S5 AC1: "STOP" from an opted-in customer writes one opt_out entry from System with the message id, and the send check then refuses her', async () => {
    const meera = await addCustomer(h, { name: 'Meera Iyer', phone: '+919884021107', optedIn: true });
    expect(await receive({ messageId: 'wamid.MEERA-1' })).toBe('opted_out');
    expect(await ledger(meera.id)).toEqual([
      { kind: 'opt_out', source: 'whatsapp_reply', channel: 'whatsapp', recorded_by: null, evidence_ref: 'wamid.MEERA-1', at: SERVER_NOW },
    ]);
    expect((await customerRow(h, meera.code))?.opted_in).toBe(false);
    const audit = await customerAudit(h, 'customer_opted_out', meera.code);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor_id: null,
      actor_name: 'WhatsApp intake',
      actor_role: 'system',
      reference: 'wamid.MEERA-1',
      before_value: { optedIn: true },
      after_value: { optedIn: false, consentSource: 'whatsapp_reply' },
    });
    expect(await consentAtSend(h.pool, h.shop, meera.code)).toEqual({ allowed: false, reason: 'opted_out' });
  });

  it('S5 AC2: a sentence that contains "stop" is not an opt-out and writes nothing', async () => {
    const c = await addCustomer(h, { name: 'Order Keeper', phone: '+919800000401', optedIn: true });
    const events = await eventCount();
    for (const text of ["please don't stop the order", 'stop the polishing']) {
      expect(await receive({ fromPhone: '+919800000401', text, messageId: `wamid.${text.length}` }), text).toBe('not_opt_out');
    }
    expect(await receive({ fromPhone: '+919800000401', text: ' stop ', messageId: 'wamid.ORDER-STOP' })).toBe('opted_out');
    expect(await eventCount()).toBe(events + 1);
    expect((await customerRow(h, c.code))?.opted_in).toBe(false);
  });

  it('S5 AC3: the same message delivered twice writes one entry, even after the customer opted in again', async () => {
    const c = await addCustomer(h, { name: 'Twice Delivered', phone: '+919800000402', optedIn: true });
    expect(await receive({ fromPhone: '+919800000402', messageId: 'wamid.TWICE-1' })).toBe('opted_out');
    expect(await receive({ fromPhone: '+919800000402', messageId: 'wamid.TWICE-1' })).toBe('duplicate');
    await h.asStaff('recordConsent', { customerId: c.code, kind: 'opt_in', source: 'counter' });
    expect(await receive({ fromPhone: '+919800000402', messageId: 'wamid.TWICE-1' })).toBe('duplicate');
    expect((await ledger(c.id)).filter((e) => e.evidence_ref === 'wamid.TWICE-1')).toHaveLength(1);
    expect((await customerRow(h, c.code))?.opted_in).toBe(true);
  });

  it('S5 AC4: "STOP" from a phone no customer holds writes no entry and no audit entry', async () => {
    const events = await eventCount();
    const entries = await auditCount(h);
    expect(await receive({ fromPhone: '+919800000499', messageId: 'wamid.NOBODY' })).toBe('no_customer');
    expect(await receive({ fromPhone: '12', messageId: 'wamid.SHORT' })).toBe('no_customer');
    expect(await eventCount()).toBe(events);
    expect(await auditCount(h)).toBe(entries);
  });

  it('S5: a customer who is not opted in gets no second opt-out', async () => {
    const c = await addCustomer(h, { name: 'Already Out', phone: '+919800000403', optedIn: false });
    const entries = await auditCount(h);
    expect(await receive({ fromPhone: '+919800000403', messageId: 'wamid.ALREADY' })).toBe('already_opted_out');
    expect(await ledger(c.id)).toEqual([]);
    expect(await auditCount(h)).toBe(entries);
  });

  it('S5 AC5: the consent history shows the WhatsApp reply with the message reference', async () => {
    const c = await addCustomer(h, { name: 'History Reader', phone: '+919800000404', optedIn: true });
    await receive({ fromPhone: '+919800000404', messageId: 'wamid.HISTORY-1' });
    const res = await h.asStaff('listConsentHistory', { customerId: c.code });
    expect((res.body.items as unknown[])[0]).toMatchObject({
      kind: 'opt_out',
      source: 'whatsapp_reply',
      recordedBy: null,
      evidenceRef: 'wamid.HISTORY-1',
    });
  });

  it('S6 AC1, AC2: an opt-out that commits after a send started is seen by the next check in that send', async () => {
    const c = await addCustomer(h, { name: 'Mid Broadcast', phone: '+919800000405' });
    await h.asStaff('recordConsent', { customerId: c.code, kind: 'opt_in', source: 'counter' });
    const send = await h.pool.connect();
    try {
      await send.query('begin');
      expect(await consentAtSend(send, h.shop, c.code)).toEqual({ allowed: true, reason: null });
      expect(await receive({ fromPhone: '+919800000405', messageId: 'wamid.MID-1' })).toBe('opted_out');
      expect(await consentAtSend(send, h.shop, c.code)).toEqual({ allowed: false, reason: 'opted_out' });
      await send.query('commit');
    } finally {
      send.release();
    }
  });

  it('S6 AC3: a customer with no entry, an opted-out one at the counter, an erased or an unknown one is not sent to', async () => {
    const none = await addCustomer(h, { name: 'No Entry', phone: '+919800000406' });
    const counter = await addCustomer(h, { name: 'Counter Out', phone: '+919800000407' });
    await h.asStaff('recordConsent', { customerId: counter.code, kind: 'opt_in', source: 'counter' });
    await h.asStaff('recordConsent', { customerId: counter.code, kind: 'opt_out', source: 'counter' });
    const erased = await addCustomer(h, { name: 'Erased customer', phone: null, status: 'erased' });
    for (const code of [none.code, counter.code, erased.code, 'CU-990']) {
      expect(await consentAtSend(h.pool, h.shop, code), code).toEqual({ allowed: false, reason: 'opted_out' });
    }
  });
});
