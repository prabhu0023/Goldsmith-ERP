/**
 * EP-12 schema (S1, S2, S3, S4, S7, S11): sender identities, templates, outbound and inbound
 * messages, their checks and keys, the partial idempotency index, and the audit kinds.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { columnsOf, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';
import { newUser } from '../support/api-harness.js';
describeDb('EP-12 WhatsApp schema', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(2);
  });
  afterAll(async () => {
    await pool.end();
  });
  async function sender(shopId: string, ref = 'pn-1', name = 'Sanjay Seth'): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      `insert into whatsapp_sender_identities (shop_id, display_name, phone_e164, provider_account_ref)
       values ($1, $2, '+919800000001', $3) returning id`,
      [shopId, name, ref],
    );
    return rows[0].id;
  }
  async function template(shopId: string, name = 'edit_token', status = 'approved'): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      `insert into whatsapp_templates (shop_id, name, purpose, language, body, secret_variables, status, created_at, updated_at)
       values ($1, $2, 'edit_token', 'en', 'JGD: confirm edit to {{1}}. Token {{2}}', '{2}', $3, now(), now()) returning id`,
      [shopId, name, status],
    );
    return rows[0].id;
  }
  it('S1 AC5: a sender identity is unique per shop by provider account reference and display name', async () => {
    const { shopId } = await newShop(pool, 'WA senders');
    await sender(shopId);
    await expectPgError(sender(shopId, 'pn-1', 'Other'), '23505');
    await expectPgError(sender(shopId, 'pn-2', 'Sanjay Seth'), '23505');
    const cols = await columnsOf(pool, 'whatsapp_sender_identities');
    expect(Object.keys(cols)).toEqual(
      expect.arrayContaining(['display_name', 'phone_e164', 'provider_account_ref', 'shop_id']),
    );
  });
  it('S2, S11: templates check name, purpose and status, and hold secret variable positions', async () => {
    const { shopId } = await newShop(pool, 'WA templates');
    await template(shopId);
    await expectPgError(template(shopId), '23505');
    await expectPgError(template(shopId, 'Bad Name'), '23514');
    await expectPgError(template(shopId, 'wish_birthday', 'paused'), '23514');
    await expectPgError(
      pool.query(
        `insert into whatsapp_templates (shop_id, name, purpose, language, body, created_at, updated_at)
         values ($1, 'sign_in', 'sign_in', 'en', 'x', now(), now())`,
        [shopId],
      ),
      '23514',
    );
    const cols = await columnsOf(pool, 'whatsapp_templates');
    expect(cols.status.default).toBe("'pending'::text");
    expect(cols.secret_variables.type).toBe('ARRAY');
    expect(cols.updated_at.type).toBe('timestamp with time zone');
    expect(cols.rejection_reason.nullable).toBe(true);
  });
  it('S3, S4, S12: outbound keys, the session flag and the partial idempotency index', async () => {
    const shop = await newShop(pool, 'WA outbound');
    const user = await newUser(pool, shop, { name: 'Sanjay Seth', role: 'owner' });
    const from = await sender(shop.shopId);
    const tpl = await template(shop.shopId);
    const insert = (code: string, over: { key?: string; status?: string; session?: boolean; providerId?: string } = {}) =>
      pool.query(
        `insert into whatsapp_outbound_messages (shop_id, code, recipient_type, recipient_user_id, recipient_phone,
           sender_identity_id, template_id, session, status, created_at, idempotency_key, provider_message_id)
         values ($1, $2, 'user', $3, '+919841033333', $4, $5, $6, $7, now(), $8, $9)`,
        [
          shop.shopId,
          code,
          user,
          from,
          over.session ? null : tpl,
          over.session ?? false,
          over.status ?? 'sent',
          over.key ?? null,
          over.providerId ?? null,
        ],
      );
    await insert('WA-2026-00001', { key: 'notify:NT-2026-00001', status: 'failed' });
    // A retry after a failure adds a row with the same key (S12 AC2) ...
    await insert('WA-2026-00002', { key: 'notify:NT-2026-00001', status: 'sent', providerId: 'wamid.1' });
    // ... but a second live row with the key is refused (S3 AC5).
    await expectPgError(insert('WA-2026-00003', { key: 'notify:NT-2026-00001', status: 'queued' }), '23505');
    await expectPgError(insert('WA-2026-00004', { providerId: 'wamid.1' }), '23505');
    await expectPgError(insert('WA-2026-00005', { status: 'bounced' }), '23514');
    await expectPgError(insert('WA-2026-00002'), '23505');
    await insert('WA-2026-00006', { session: true });
    // A session flag with a template, or a template message without one, breaks the check.
    await expectPgError(
      pool.query(
        `insert into whatsapp_outbound_messages (shop_id, code, recipient_type, recipient_user_id, recipient_phone,
           sender_identity_id, template_id, session, created_at)
         values ($1, 'WA-2026-00007', 'user', $2, '+919841033333', $3, $4, true, now())`,
        [shop.shopId, user, from, tpl],
      ),
      '23514',
    );
    await expectPgError(
      pool.query(
        `insert into whatsapp_outbound_messages (shop_id, code, recipient_type, recipient_customer_id, recipient_phone,
           sender_identity_id, template_id, session, created_at)
         values ($1, 'WA-2026-00008', 'customer', null, '+919841033333', $2, $3, false, now())`,
        [shop.shopId, from, tpl],
      ),
      '23514',
    );
    const cols = await columnsOf(pool, 'whatsapp_outbound_messages');
    expect(cols.status.default).toBe("'queued'::text");
    for (const c of ['sent_at', 'delivered_at', 'read_at', 'created_at']) expect(cols[c].type).toBe('timestamp with time zone');
    expect(cols.variables.type).toBe('jsonb');
  });
  it('S7: an inbound message is unique per shop by provider id', async () => {
    const { shopId } = await newShop(pool, 'WA inbound');
    const insert = (wamid: string, key = `whatsapp:${wamid}`) =>
      pool.query(
        `insert into whatsapp_inbound_messages (shop_id, provider_message_id, sender_phone, text, received_at, window_ends_at, dedupe_key)
         values ($1, $2, '+919003744120', 'Hello', now(), now() + interval '24 hours', $3)`,
        [shopId, wamid, key],
      );
    await insert('wamid.in.1');
    await expectPgError(insert('wamid.in.1', 'other'), '23505');
    await expectPgError(insert('wamid.in.2', 'whatsapp:wamid.in.1'), '23505');
    const cols = await columnsOf(pool, 'whatsapp_inbound_messages');
    expect(cols.opt_out.default).toBe('false');
    expect(cols.window_ends_at.type).toBe('timestamp with time zone');
    expect(cols.handed_to_lead_code.nullable).toBe(true);
  });
  it('S2: the audit checks accept the WhatsApp template kinds and entity type', async () => {
    const { shopId } = await newShop(pool, 'WA audit');
    for (const kind of ['whatsapp_template_registered', 'whatsapp_template_status_changed', 'customer_opted_out']) {
      await pool.query(
        `insert into audit_entries (shop_id, actor_id, actor_name, actor_role, kind, entity_type, entity_id)
         values ($1, null, 'WhatsApp intake', 'system', $2, 'whatsapp_template', 'edit_token')`,
        [shopId, kind],
      );
    }
    await expectPgError(
      pool.query(
        `insert into audit_entries (shop_id, actor_id, actor_name, actor_role, kind, entity_type, entity_id)
         values ($1, null, 'WhatsApp intake', 'system', 'whatsapp_sent', 'whatsapp_template', 'edit_token')`,
        [shopId],
      ),
      '23514',
    );
  });
});
