/**
 * Set-up for the EP-29 intake tests: a notify shop with the WhatsApp sender numbers, the EP-12
 * webhook job wired to the real lead intake (whatsappLeadIntake) with a FakeWhatsAppProvider and
 * memory file storage, a manual clock at MESSAGE_AT, and readers for leads, intake rows, fields,
 * attachments, SLA timers, audit entries and live events.
 */
import type pg from 'pg';
import { MemoryStorage } from '../../src/files/memory-storage.js';
import { whatsappWebhookJob } from '../../src/whatsapp/inbound.js';
import { type LeadIntake, whatsappLeadIntake } from '../../src/whatsapp/lead-intake.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { notifyShop } from '../notifications/notify-test-helpers.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import { addSenders, MESSAGE_AT, messagesChange, metaBody, queueWebhook } from '../whatsapp/whatsapp-test-helpers.js';
type Shop = Awaited<ReturnType<typeof notifyShop>>;
const MB = 1024 * 1024;
/** Ramesh Sharma's WhatsApp number as Meta sends it ("+91 98401 55504"). */
export const RAMESH_WA = '919840155504';
/** An unknown sender ("+91 90037 44120"). */
export const UNKNOWN_WA = '919003744120';
export async function startIntake(pool: pg.Pool, name: string, opts: { intake?: LeadIntake } = {}) {
  const shop = await notifyShop(pool, name);
  await addSenders(pool, shop.ctx);
  const fake = new FakeWhatsAppProvider();
  const clock = manualClock(MESSAGE_AT);
  const storage = new MemoryStorage();
  const lines: string[] = [];
  const files = { storage, clock, limits: { maxBytes: 10 * MB }, log: (l: string) => lines.push(l) };
  const job = whatsappWebhookJob({
    pool,
    provider: fake,
    intake: opts.intake ?? whatsappLeadIntake(),
    files,
    optOutKeywords: ['STOP'],
    log: (l) => lines.push(l),
  });
  /** Deliver `messages` in one webhook body and run the job once. */
  const deliver = async (...messages: Array<Record<string, unknown>>) => {
    await queueWebhook(pool, shop.ctx, metaBody(messagesChange(...messages)), clock.now());
    await makeScheduler(pool, clock, shop, [job]).tick();
  };
  return { shop, fake, clock, storage, lines, job, deliver };
}
/** A customer with a fixed code (CU-004, CU-002, …) holding `phone` ("+919840155504"). */
export async function addCustomer(pool: pg.Pool, shop: Shop, code: string, name: string, phone: string): Promise<{ id: string; code: string }> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into customers (shop_id, code, name, phone, customer_group, opted_in) values ($1, $2, $3, $4, 'Regular', true) returning id`,
    [shop.shopId, code, name, phone],
  );
  return { id: rows[0].id, code };
}
export interface IntakeLead {
  id: string;
  code: string;
  title: string;
  source: string;
  state: string;
  confidence: string;
  arrived_at: Date;
  customer_name: string;
  phone: string | null;
  customer_id: string | null;
  message: string | null;
  broadcast_id: string | null;
  sla_limit_hours: number | null;
  version: number;
}
export async function leadsOf(pool: pg.Pool, shop: Shop): Promise<IntakeLead[]> {
  const { rows } = await pool.query<IntakeLead>(
    `select id, code, title, source, state, confidence, arrived_at, customer_name, phone, customer_id, message, broadcast_id,
            sla_limit_hours, version
       from leads where shop_id = $1 order by code`,
    [shop.shopId],
  );
  return rows;
}
export interface IntakeRow {
  id: string;
  channel: string;
  provider_message_id: string;
  thread_id: string | null;
  sender_phone: string | null;
  received_at: Date;
  raw_text: string | null;
  attachment_file_ids: string[];
  not_kept_notes: string[];
  content_hash: string | null;
  lead_code: string | null;
  duplicate_of: string | null;
}
/** inbound_messages rows with their lead's code, oldest first. */
export async function intakeRowsOf(pool: pg.Pool, shop: Shop): Promise<IntakeRow[]> {
  const { rows } = await pool.query<IntakeRow>(
    `select m.id, m.channel, m.provider_message_id, m.thread_id, m.sender_phone, m.received_at, m.raw_text, m.attachment_file_ids,
            m.not_kept_notes, m.content_hash, l.code as lead_code, m.duplicate_of
       from inbound_messages m left join leads l on l.shop_id = m.shop_id and l.id = m.lead_id
      where m.shop_id = $1 order by m.received_at, m.created_at, m.provider_message_id`,
    [shop.shopId],
  );
  return rows;
}
export async function fieldsOf(pool: pg.Pool, shop: Shop, code: string) {
  const { rows } = await pool.query(
    `select f.position, f.field_key, f.label, f.value, f.flagged
       from lead_fields f join leads l on l.shop_id = f.shop_id and l.id = f.lead_id
      where l.shop_id = $1 and l.code = $2 order by f.position`,
    [shop.shopId, code],
  );
  return rows;
}
export async function attachmentsOf(pool: pg.Pool, shop: Shop, code: string) {
  const { rows } = await pool.query(
    `select f.code as file, a.role, a.position, a.attached_by_name
       from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
       join leads l on l.shop_id = a.shop_id and l.id = a.lead_id
      where l.shop_id = $1 and l.code = $2 order by a.position`,
    [shop.shopId, code],
  );
  return rows;
}
/** Pending lead-sla-breach timers in the shop. */
export async function slaTimerCount(pool: pg.Pool, shop: Shop): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(
    `select count(*)::int as n from pending_jobs where shop_id = $1 and job_name = 'lead-sla-breach' and status = 'pending'`,
    [shop.shopId],
  );
  return rows[0].n;
}
/** Audit entries of `kinds` in the shop, oldest first. */
export async function auditsOf(pool: pg.Pool, shop: Shop, kinds: readonly string[]) {
  const { rows } = await pool.query(
    `select kind, actor_id, actor_name, actor_role, entity_type, entity_id, before_value, after_value
       from audit_entries where shop_id = $1 and kind = any($2::text[]) order by at, id`,
    [shop.shopId, [...kinds]],
  );
  return rows;
}
/** `lead.alert` outbox rows in the shop. */
export async function leadAlertsOf(pool: pg.Pool, shop: Shop) {
  const { rows } = await pool.query(
    `select entity_id, entity_version, payload from outbox_events where shop_id = $1 and topic = 'lead.alert' order by created_at, entity_id`,
    [shop.shopId],
  );
  return rows;
}
