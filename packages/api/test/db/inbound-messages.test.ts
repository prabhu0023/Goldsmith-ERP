/**
 * EP-29-S1 schema: inbound_messages (channel, sender, ids, attachments, duplicate link), the lead
 * field correction columns, leads.broadcast_id and the lead_not_an_order audit kind.
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { newUser } from '../support/api-harness.js';
import { columnsOf, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';
describeDb('EP-29-S1 inbound messages schema', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(2);
  });
  afterAll(async () => {
    await pool.end();
  });
  interface Row {
    channel?: string;
    providerMessageId: string;
    emailMessageId?: string | null;
    threadId?: string | null;
    senderPhone?: string | null;
    senderAddress?: string | null;
    receivedAt?: string;
    rawText?: string | null;
    files?: string[];
    duplicateOf?: string | null;
  }
  const insert = (shopId: string, r: Row) =>
    pool.query<{ id: string }>(
      `insert into inbound_messages (shop_id, channel, provider_message_id, email_message_id, thread_id, sender_phone, sender_address,
         received_at, raw_text, attachment_file_ids, duplicate_of)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10::text[], '{}'), $11) returning id`,
      [
        shopId,
        r.channel ?? 'whatsapp',
        r.providerMessageId,
        r.emailMessageId ?? null,
        r.threadId ?? null,
        r.senderPhone === undefined ? '+91 98401 55504' : r.senderPhone,
        r.senderAddress ?? null,
        r.receivedAt ?? '2026-11-21T02:14:00+05:30',
        r.rawText ?? null,
        r.files ?? null,
        r.duplicateOf ?? null,
      ],
    );
  it('AC1: a WhatsApp message keeps channel, ids, sender, the UTC arrival, the text and an empty attachment list', async () => {
    const { shopId } = await newShop(pool, 'Inbound AC1');
    const { rows } = await insert(shopId, { providerMessageId: 'wamid.S1.1', threadId: '+91 98401 55504', rawText: 'need 2 temple haram' });
    const stored = await pool.query('select * from inbound_messages where id = $1', [rows[0].id]);
    expect(stored.rows[0]).toMatchObject({
      channel: 'whatsapp',
      provider_message_id: 'wamid.S1.1',
      thread_id: '+91 98401 55504',
      sender_phone: '+91 98401 55504',
      raw_text: 'need 2 temple haram',
      attachment_file_ids: [],
      not_kept_notes: [],
      lead_id: null,
      duplicate_of: null,
    });
    expect((stored.rows[0].received_at as Date).toISOString()).toBe('2026-11-20T20:44:00.000Z');
  });
  it('AC2: an email keeps the SES id, the Message-ID header, the thread, the sender address and its file ids', async () => {
    const { shopId } = await newShop(pool, 'Inbound AC2');
    const { rows } = await insert(shopId, {
      channel: 'email',
      providerMessageId: 'ses-0001',
      emailMessageId: '<po-4471@srimurugan.example>',
      threadId: '<po-4471@srimurugan.example>',
      senderPhone: null,
      senderAddress: 'orders@srimurugan.example',
      files: ['FILE-2026-00001', 'FILE-2026-00002'],
    });
    const stored = await pool.query('select * from inbound_messages where id = $1', [rows[0].id]);
    expect(stored.rows[0]).toMatchObject({
      channel: 'email',
      provider_message_id: 'ses-0001',
      email_message_id: '<po-4471@srimurugan.example>',
      sender_address: 'orders@srimurugan.example',
      sender_phone: null,
      attachment_file_ids: ['FILE-2026-00001', 'FILE-2026-00002'],
    });
  });
  it('AC3: a second row with the same channel and provider message id is refused; another channel or shop is not', async () => {
    const { shopId } = await newShop(pool, 'Inbound AC3');
    await insert(shopId, { providerMessageId: 'wamid.S1.3' });
    await expectPgError(insert(shopId, { providerMessageId: 'wamid.S1.3' }), '23505');
    await insert(shopId, { channel: 'email', providerMessageId: 'wamid.S1.3', senderPhone: null, senderAddress: 'a@example.com' });
    const other = await newShop(pool, 'Inbound AC3 other');
    await insert(other.shopId, { providerMessageId: 'wamid.S1.3' });
  });
  it('AC4: channel sms, a duplicate_of to a missing message and a row with no sender are refused', async () => {
    const { shopId } = await newShop(pool, 'Inbound AC4');
    await expectPgError(insert(shopId, { channel: 'sms', providerMessageId: 'sms-1' }), '23514');
    await expectPgError(insert(shopId, { providerMessageId: 'wamid.S1.4', duplicateOf: randomUUID() }), '23503');
    await expectPgError(insert(shopId, { providerMessageId: 'wamid.S1.4b', senderPhone: null }), '23514');
    const first = await insert(shopId, { providerMessageId: 'wamid.S1.4c' });
    await insert(shopId, { providerMessageId: 'wamid.S1.4d', duplicateOf: first.rows[0].id });
    // A link to another shop's message is a missing message here.
    const other = await newShop(pool, 'Inbound AC4 other');
    await expectPgError(insert(other.shopId, { providerMessageId: 'wamid.S1.4e', duplicateOf: first.rows[0].id }), '23503');
  });
  it('AC5 (corrected half): a lead field starts with no corrected value and no corrector; the corrector is a user of the shop', async () => {
    const shop = await newShop(pool, 'Inbound AC5');
    const lead = await pool.query<{ id: string }>(
      `insert into leads (shop_id, code, source, state) values ($1, 'LD-2026-208', 'whatsapp', 'needs_glance') returning id`,
      [shop.shopId],
    );
    const field = await pool.query<{ id: string; flagged: boolean; corrected_value: string | null; corrected_by: string | null }>(
      `insert into lead_fields (shop_id, lead_id, position, field_key, label, value, flagged)
       values ($1, $2, 0, 'weight', 'Target weight on each haram', 'around 80 g', true) returning id, flagged, corrected_value, corrected_by`,
      [shop.shopId, lead.rows[0].id],
    );
    expect(field.rows[0]).toMatchObject({ flagged: true, corrected_value: null, corrected_by: null });
    const rajesh = await newUser(pool, shop, { name: 'Rajesh Verma', role: 'staff' });
    await pool.query(`update lead_fields set corrected_value = '78.5 g', corrected_by = $2 where id = $1`, [field.rows[0].id, rajesh]);
    const other = await newShop(pool, 'Inbound AC5 other');
    const stranger = await newUser(pool, other, { name: 'Someone Else', role: 'staff' });
    await expectPgError(pool.query('update lead_fields set corrected_by = $2 where id = $1', [field.rows[0].id, stranger]), '23503');
    const cols = await columnsOf(pool, 'lead_fields');
    expect(cols.corrected_value.nullable).toBe(true);
    expect(cols.corrected_by.type).toBe('uuid');
  });
  it('S11: a lead links to a broadcast of its own shop only', async () => {
    const shop = await newShop(pool, 'Inbound S11');
    const broadcast = await pool.query<{ id: string }>(
      `insert into broadcasts (shop_id, code, audience) values ($1, 'BC-2026-0007', 'VIP Bridal') returning id`,
      [shop.shopId],
    );
    await pool.query(`insert into leads (shop_id, code, source, state, broadcast_id) values ($1, 'LD-2026-301', 'whatsapp', 'needs_glance', $2)`, [
      shop.shopId,
      broadcast.rows[0].id,
    ]);
    const other = await newShop(pool, 'Inbound S11 other');
    await expectPgError(
      pool.query(`insert into leads (shop_id, code, source, state, broadcast_id) values ($1, 'LD-2026-302', 'whatsapp', 'needs_glance', $2)`, [
        other.shopId,
        broadcast.rows[0].id,
      ]),
      '23503',
    );
  });
  it('S14: the audit kind check accepts lead_not_an_order and keeps the older kinds', async () => {
    const { shopId } = await newShop(pool, 'Inbound S14');
    for (const kind of ['lead_not_an_order', 'lead_created', 'lead_lost', 'whatsapp_template_status_changed', 'customer_opted_out']) {
      await pool.query(
        `insert into audit_entries (shop_id, actor_id, actor_name, actor_role, kind, entity_type, entity_id)
         values ($1, null, 'System (WhatsApp intake)', 'system', $2, 'lead', 'LD-2026-208')`,
        [shopId, kind],
      );
    }
    await expectPgError(
      pool.query(
        `insert into audit_entries (shop_id, actor_id, actor_name, actor_role, kind, entity_type, entity_id)
         values ($1, null, 'System (WhatsApp intake)', 'system', 'lead_not_a_kind', 'lead', 'LD-2026-208')`,
        [shopId],
      ),
      '23514',
    );
  });
});
