/**
 * EP-29-S11 broadcast replies: a WhatsApp reply to a broadcast message becomes a lead linked to
 * the broadcast and its recipient, titled "<name> · replied to the broadcast". The broadcast
 * OutboundMessage is inserted directly, as EP-33 will send it.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { inboundOf, MESSAGE_AT, textMessage } from '../whatsapp/whatsapp-test-helpers.js';
import { addCustomer, auditsOf, fieldsOf, leadAlertsOf, leadsOf, startIntake } from './intake-test-helpers.js';
const PRIYA_WA = '919884022202';
const REPLY = 'I like the second necklace, can I see it on Saturday?';
describeDb('EP-29-S11 broadcast reply', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(4);
  });
  afterAll(async () => {
    await pool.end();
  });
  async function setup(name: string) {
    const s = await startIntake(pool, name);
    const priya = await addCustomer(pool, s.shop, 'CU-002', 'Priya Malhotra', `+${PRIYA_WA}`);
    const broadcast = await pool.query<{ id: string }>(
      `insert into broadcasts (shop_id, code, audience, message) values ($1, 'BC-2026-0007', 'VIP Bridal', 'Our new bridal collection is in') returning id`,
      [s.shop.shopId],
    );
    const sender = await pool.query<{ id: string }>(
      `select id from whatsapp_sender_identities where shop_id = $1 and provider_account_ref = 'pn-1001'`,
      [s.shop.shopId],
    );
    await pool.query(
      `insert into whatsapp_outbound_messages (shop_id, code, recipient_type, recipient_customer_id, recipient_phone, sender_identity_id,
         session, session_text, provider_message_id, status, created_at, sent_at, source_kind, source_id)
       values ($1, 'WA-2026-00042', 'customer', $2, $3, $4, true, 'Our new bridal collection is in', 'wamid.out.42', 'sent', $5, $5,
         'broadcast', 'BC-2026-0007')`,
      [s.shop.shopId, priya.id, `+${PRIYA_WA}`, sender.rows[0].id, new Date(Date.parse(MESSAGE_AT) - 3600_000)],
    );
    const reply = (id: string, text: string, context = true) =>
      textMessage(id, PRIYA_WA, text, context ? { context: { from: '919800000001', id: 'wamid.out.42' } } : {});
    return { ...s, priya, broadcastId: broadcast.rows[0].id, reply };
  }
  it('AC1, AC2: Priya’s reply is a needs_glance lead with the broadcast, CU-002, the title and the reply as message', async () => {
    const s = await setup('Reply AC1');
    await s.deliver(s.reply('wamid.R1', REPLY));
    const [lead] = await leadsOf(pool, s.shop);
    expect(lead).toMatchObject({
      state: 'needs_glance',
      source: 'whatsapp',
      confidence: 'unsure',
      broadcast_id: s.broadcastId,
      customer_id: s.priya.id,
      customer_name: 'Priya Malhotra',
      title: 'Priya Malhotra · replied to the broadcast',
      message: REPLY,
    });
    expect(await fieldsOf(pool, s.shop, lead.code)).toEqual([
      { position: 0, field_key: 'customer', label: 'Customer', value: 'Priya Malhotra', flagged: false },
      { position: 1, field_key: 'items', label: 'What they want', value: REPLY, flagged: true },
    ]);
    const [audit] = await auditsOf(pool, s.shop, ['lead_created']);
    expect(audit.after_value).toMatchObject({ customerId: 'CU-002', broadcastId: 'BC-2026-0007' });
  });
  it('AC3: with no replied-to id the message is an ordinary WhatsApp lead; no broadcast is guessed', async () => {
    const s = await setup('Reply AC3');
    await s.deliver(s.reply('wamid.R3', REPLY, false));
    const [lead] = await leadsOf(pool, s.shop);
    expect(lead).toMatchObject({ broadcast_id: null, customer_id: s.priya.id, title: 'Priya Malhotra' });
  });
  it('AC4: STOP in reply to the broadcast switches consent off and makes no lead', async () => {
    const s = await setup('Reply AC4');
    await s.deliver(s.reply('wamid.R4', 'STOP'));
    expect(await leadsOf(pool, s.shop)).toEqual([]);
    const { rows } = await pool.query<{ opted_in: boolean }>('select opted_in from customers where id = $1', [s.priya.id]);
    expect(rows[0].opted_in).toBe(false);
    expect((await inboundOf(pool, s.shop.ctx)).map((r) => r.opt_out)).toEqual([true]);
    // EP-34-S9 AC4: no lead and no reply recorded on the broadcast.
    expect((await pool.query('select count(*)::int as n from broadcast_recipients where shop_id = $1 and replied_at is not null', [s.shop.shopId])).rows[0].n).toBe(0);
  });
  it('EP-34-S9 AC1: the recipient row gets the reply time and the lead; a second reply keeps the first time', async () => {
    const s = await setup('Reply S9 AC1');
    const recipient = await pool.query<{ id: string }>(
      `insert into broadcast_recipients (shop_id, broadcast_id, customer_id) values ($1, $2, $3) returning id`,
      [s.shop.shopId, s.broadcastId, s.priya.id],
    );
    await s.deliver(s.reply('wamid.R6', REPLY));
    const row = async () =>
      (await pool.query('select replied_at, lead_id from broadcast_recipients where id = $1', [recipient.rows[0].id])).rows[0];
    const [lead] = await leadsOf(pool, s.shop);
    const [first] = await inboundOf(pool, s.shop.ctx);
    expect(await row()).toEqual({ replied_at: first.received_at, lead_id: lead.id });
    await s.deliver(s.reply('wamid.R7', 'And the haram too?'));
    expect(await row()).toEqual({ replied_at: first.received_at, lead_id: lead.id });
  });
  it('EP-34-S9: a reply from a number that is not the recipient’s sets nothing on the recipient row', async () => {
    const s = await setup('Reply S9 other');
    const recipient = await pool.query<{ id: string }>(
      `insert into broadcast_recipients (shop_id, broadcast_id, customer_id) values ($1, $2, $3) returning id`,
      [s.shop.shopId, s.broadcastId, s.priya.id],
    );
    await s.deliver(textMessage('wamid.R8', '919800099999', REPLY, { context: { from: '919800000001', id: 'wamid.out.42' } }));
    expect((await leadsOf(pool, s.shop))[0].broadcast_id).toBe(s.broadcastId);
    expect((await pool.query('select replied_at, lead_id from broadcast_recipients where id = $1', [recipient.rows[0].id])).rows[0]).toEqual({ replied_at: null, lead_id: null });
  });
  it('AC5: the lead raises lead.alert (arrived) in the same transaction and its SLA counts from the reply', async () => {
    const s = await setup('Reply AC5');
    await s.deliver(s.reply('wamid.R5', REPLY));
    const [lead] = await leadsOf(pool, s.shop);
    expect(await leadAlertsOf(pool, s.shop)).toEqual([{ entity_id: lead.code, entity_version: 1, payload: { phase: 'arrived', state: 'needs_glance', source: 'whatsapp', slaPhase: 'running' } }]);
    const [inbound] = await inboundOf(pool, s.shop.ctx);
    expect(lead.arrived_at).toEqual(inbound.received_at);
  });
  it('EP-34-S9 AC3: Priya’s reply to a showcase sent to her is a needs_glance lead linked to the showcase and CU-002', async () => {
    const s = await setup('Reply S9 AC3');
    const showcase = await pool.query<{ id: string }>(`insert into showcases (shop_id, code, customer_id, sent_at) values ($1, 'SC-2026-0003', $2, now()) returning id`, [
      s.shop.shopId,
      s.priya.id,
    ]);
    const sender = await pool.query<{ id: string }>(
      `select id from whatsapp_sender_identities where shop_id = $1 and provider_account_ref = 'pn-1001'`,
      [s.shop.shopId],
    );
    await pool.query(
      `insert into whatsapp_outbound_messages (shop_id, code, recipient_type, recipient_customer_id, recipient_phone, sender_identity_id,
         session, session_text, provider_message_id, status, created_at, sent_at, source_kind, source_id)
       values ($1, 'WA-2026-00043', 'customer', $2, $3, $4, true, 'Here are a few pieces', 'wamid.out.43', 'sent', $5, $5, 'catalogue', 'SC-2026-0003')`,
      [s.shop.shopId, s.priya.id, `+${PRIYA_WA}`, sender.rows[0].id, new Date(Date.parse(MESSAGE_AT) - 3600_000)],
    );
    await s.deliver(textMessage('wamid.R9', PRIYA_WA, REPLY, { context: { from: '919800000001', id: 'wamid.out.43' } }));
    const [lead] = await leadsOf(pool, s.shop);
    expect(lead).toMatchObject({
      state: 'needs_glance',
      source: 'whatsapp',
      broadcast_id: null,
      customer_id: s.priya.id,
      customer_name: 'Priya Malhotra',
      title: 'Priya Malhotra · replied to the broadcast',
      message: REPLY,
    });
    const linked = await pool.query('select showcase_id from leads where id = $1', [lead.id]);
    expect(linked.rows[0].showcase_id).toBe(showcase.rows[0].id);
    const [audit] = await auditsOf(pool, s.shop, ['lead_created']);
    expect(audit.after_value).toMatchObject({ customerId: 'CU-002', broadcastId: null, showcaseId: 'SC-2026-0003' });
    // A showcase has no recipient row: nothing is set on any broadcast recipient.
    expect((await pool.query('select count(*)::int as n from broadcast_recipients where shop_id = $1 and replied_at is not null', [s.shop.shopId])).rows[0].n).toBe(0);
  });
});
