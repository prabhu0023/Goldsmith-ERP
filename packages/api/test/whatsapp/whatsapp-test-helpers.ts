/**
 * Helpers for the EP-12 tests: sender numbers, templates stored as the provider left them,
 * customers with or without WhatsApp consent, inbound messages that open a conversation window,
 * readers for the outbound and inbound rows, Meta webhook bodies, the webhook job run outside
 * the scheduler, and a lead intake double.
 */
import { createHash } from 'node:crypto';
import type pg from 'pg';
import type { ShopContext } from '../../src/db/shop-context.js';
import type { JobDefinition } from '../../src/jobs/job-definition.js';
import { scheduleJob } from '../../src/jobs/job-store.js';
import { runInTransaction } from '../../src/pipeline/operation-transaction.js';
import type { LeadHandoff, LeadIntake } from '../../src/whatsapp/lead-intake.js';
import { syncSenderIdentities } from '../../src/whatsapp/sender-identities.js';
import { WHATSAPP_WEBHOOK_JOB, WHATSAPP_WEBHOOK_MAX_ATTEMPTS } from '../../src/whatsapp/webhook-router.js';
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
// Meta webhook bodies (EP-12-S6 to S10) and a way to run the webhook job.
export interface MetaChange {
  field: string;
  value: Record<string, unknown>;
}
export const metaBody = (...changes: MetaChange[]) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'waba-test', changes }],
});
/** Unix seconds, as Meta sends them. */
export const metaTime = (iso: string): string => String(Math.floor(Date.parse(iso) / 1000));
export const messagesChange = (...messages: Array<Record<string, unknown>>): MetaChange => ({
  field: 'messages',
  value: {
    messaging_product: 'whatsapp',
    metadata: { display_phone_number: '919800000001', phone_number_id: DEFAULT_SENDER_REF },
    messages,
  },
});
/** When the test messages were sent: 11:00 in the shop on 1 Dec 2026, the tests' NOW. */
export const MESSAGE_AT = '2026-12-01T05:30:00.000Z';
export const textMessage = (id: string, from: string, body: string, extra: Record<string, unknown> = {}) => ({
  id,
  from,
  timestamp: metaTime(MESSAGE_AT),
  type: 'text',
  text: { body },
  ...extra,
});
export const imageMessage = (id: string, from: string, mediaId: string, extra: Record<string, unknown> = {}) => ({
  id,
  from,
  timestamp: metaTime(MESSAGE_AT),
  type: 'image',
  image: { id: mediaId, mime_type: 'image/jpeg', sha256: 'c2hhMjU2', ...extra },
});
export const statusesChange = (...statuses: Array<Record<string, unknown>>): MetaChange => ({
  field: 'messages',
  value: { messaging_product: 'whatsapp', metadata: { phone_number_id: DEFAULT_SENDER_REF }, statuses },
});
export const receipt = (id: string, status: string, at: string, extra: Record<string, unknown> = {}) => ({
  id,
  status,
  timestamp: metaTime(at),
  recipient_id: '919841033333',
  ...extra,
});
export const templateChange = (event: string, id: string, name: string, reason = 'NONE'): MetaChange => ({
  field: 'message_template_status_update',
  value: { event, message_template_id: id, message_template_name: name, message_template_language: 'en', reason },
});
/** Queue one whatsapp-webhook job for `body`, due now, as the webhook route does. */
export async function queueWebhook(pool: pg.Pool, shop: ShopContext, body: unknown, now: Date, runKey?: string): Promise<void> {
  await scheduleJob(pool, shop, {
    jobName: WHATSAPP_WEBHOOK_JOB,
    runKey: runKey ?? createHash('sha256').update(JSON.stringify(body)).digest('hex'),
    dueAt: now,
    maxAttempts: WHATSAPP_WEBHOOK_MAX_ATTEMPTS,
    now,
    payload: body as Record<string, unknown>,
  });
}
/** Run the job's handler for `body` in a transaction of its own, outside the scheduler. */
export function runWebhookHandler(
  pool: pg.Pool,
  shop: ShopContext,
  job: JobDefinition,
  body: unknown,
  now: Date,
  attempt = 1,
): Promise<void> {
  return runInTransaction(
    pool,
    (tx) =>
      job.handler(tx, {
        shop,
        now,
        dueAt: now,
        jobName: job.name,
        runCode: 'RUN-TEST',
        attempt,
        payload: body as Record<string, unknown>,
        actorName: `System (${job.label})`,
        claimKey: async () => true,
      }),
    () => {},
  );
}
export interface InboundRow {
  id: string;
  provider_message_id: string;
  sender_phone: string;
  text: string | null;
  media_file_ids: string[];
  received_at: Date;
  window_ends_at: Date;
  replied_to_outbound_id: string | null;
  handed_to_lead_code: string | null;
  opt_out: boolean;
  processed_at: Date | null;
  dedupe_key: string;
}
export async function inboundOf(client: Queryable, shop: ShopContext): Promise<InboundRow[]> {
  const { rows } = await client.query<InboundRow>(
    `select id, provider_message_id, sender_phone, text, media_file_ids, received_at, window_ends_at, replied_to_outbound_id,
            handed_to_lead_code, opt_out, processed_at, dedupe_key
       from whatsapp_inbound_messages where shop_id = $1 order by received_at, provider_message_id`,
    [shop.shopId],
  );
  return rows;
}
/** A lead intake double: records each handoff and answers the next lead code, LD-2026-301 first. */
export function fakeIntake(firstLead = 301): LeadIntake & { handoffs: LeadHandoff[]; failNext: () => void } {
  const handoffs: LeadHandoff[] = [];
  let next = firstLead;
  let fail = false;
  return {
    handoffs,
    failNext: () => {
      fail = true;
    },
    async handOff(_tx, _shop, handoff) {
      if (fail) {
        fail = false;
        throw new Error('lead intake is down');
      }
      handoffs.push(handoff);
      return { leadCode: `LD-2026-${next++}` };
    },
  };
}
