/**
 * Helpers for the EP-12 tests: sender numbers, templates stored as the provider left them,
 * customers with or without WhatsApp consent, inbound messages that open a conversation window,
 * and readers for the outbound rows.
 */
import type pg from 'pg';
import type { ShopContext } from '../../src/db/shop-context.js';
import { syncSenderIdentities } from '../../src/whatsapp/sender-identities.js';
import type { FakeWhatsAppProvider } from './fake-provider.js';
type Queryable = pg.Pool | pg.PoolClient;
/** The shop's two numbers; JGD Main is the default (WHATSAPP_PHONE_NUMBER_ID). */
export const SENDERS = [
  { displayName: 'JGD Main', phoneE164: '+919800000001', providerAccountRef: 'pn-1001' },
  { displayName: 'JGD Desk', phoneE164: '+919800000002', providerAccountRef: 'pn-1002' },
];
export const DEFAULT_SENDER_REF = 'pn-1001';
export const addSenders = (client: Queryable, shop: ShopContext): Promise<void> => syncSenderIdentities(client, shop, SENDERS);
export interface TemplateFixture {
  name: string;
  purpose?: string;
  body: string;
  status?: 'pending' | 'approved' | 'rejected';
  secretVariables?: number[];
}
/** Store a template as the provider left it, and teach the fake its body. */
export async function addTemplate(client: Queryable, shop: ShopContext, t: TemplateFixture, fake?: FakeWhatsAppProvider): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `insert into whatsapp_templates (shop_id, name, purpose, language, body, secret_variables, provider_template_id, status,
       created_at, updated_at)
     values ($1, $2, $3, 'en', $4, $5, $6, $7, now(), now()) returning id`,
    [shop.shopId, t.name, t.purpose ?? 'alert', t.body, t.secretVariables ?? [], `tpl-${t.name}`, t.status ?? 'approved'],
  );
  fake?.bodies.set(t.name, t.body);
  return rows[0].id;
}
let customerSeq = 800;
export async function addWaCustomer(
  client: Queryable,
  shop: ShopContext,
  c: { name: string; phone: string; optedIn: boolean; group?: string },
): Promise<{ id: string; code: string }> {
  const code = `CU-${++customerSeq}`;
  const { rows } = await client.query<{ id: string }>(
    `insert into customers (shop_id, code, name, phone, customer_group, opted_in) values ($1, $2, $3, $4, $5, $6) returning id`,
    [shop.shopId, code, c.name, c.phone, c.group ?? 'Regular', c.optedIn],
  );
  return { id: rows[0].id, code };
}
/** An inbound message from `phone` whose conversation window ends at `windowEndsAt`. */
export async function addInbound(client: Queryable, shop: ShopContext, phone: string, windowEndsAt: Date): Promise<void> {
  const wamid = `wamid.in.${Math.random().toString(36).slice(2)}`;
  await client.query(
    `insert into whatsapp_inbound_messages (shop_id, provider_message_id, sender_phone, text, received_at, window_ends_at, dedupe_key)
     values ($1, $2, $3, 'Is my ring ready?', $4::timestamptz - interval '24 hours', $4, $5)`,
    [shop.shopId, wamid, phone, windowEndsAt, `whatsapp:${wamid}`],
  );
}
export interface OutboundRow {
  code: string;
  recipient_type: string;
  recipient_user_id: string | null;
  recipient_customer_id: string | null;
  recipient_phone: string;
  sender_ref: string;
  template_name: string | null;
  session: boolean;
  variables: unknown;
  session_text: string | null;
  provider_message_id: string | null;
  status: string;
  failure_reason: string | null;
  sent_at: Date | null;
  source_kind: string | null;
  source_id: string | null;
  idempotency_key: string | null;
}
export async function outboundOf(client: Queryable, shop: ShopContext): Promise<OutboundRow[]> {
  const { rows } = await client.query<OutboundRow>(
    `select m.code, m.recipient_type, m.recipient_user_id, m.recipient_customer_id, m.recipient_phone, s.provider_account_ref as sender_ref,
            t.name as template_name, m.session, m.variables, m.session_text, m.provider_message_id, m.status, m.failure_reason,
            m.sent_at, m.source_kind, m.source_id, m.idempotency_key
       from whatsapp_outbound_messages m
       join whatsapp_sender_identities s on s.shop_id = m.shop_id and s.id = m.sender_identity_id
       left join whatsapp_templates t on t.shop_id = m.shop_id and t.id = m.template_id
      where m.shop_id = $1 order by m.created_at, m.code`,
    [shop.shopId],
  );
  return rows;
}
