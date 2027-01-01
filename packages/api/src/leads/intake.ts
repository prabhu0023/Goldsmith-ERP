/**
 * Lead intake (EP-29-S1, S3, S4, S6, S7, S11, S12, S14): one channel-neutral server function that
 * turns an inbound WhatsApp message or email into a `needs_glance` lead, in the caller's
 * transaction (FU-EP28-04). There is no parser (user decision 2026-12-02): the lead's message is
 * the text, "What they want" holds it flagged, and staff type the items on lead-review.
 *
 *   1. The message is stored once in inbound_messages by (channel, provider message id); a retried
 *      handoff finds the first row and answers its lead (S3 AC3).
 *   2. Under an advisory lock on (shop, channel, sender, text hash) a copy is found: the earliest
 *      first row with the same email Message-ID at any time (S12 AC1), else with the same sender
 *      and the same non-empty normalised text and attachments received no earlier than 30 minutes
 *      before (S12 AC2).
 *      A copy is linked to the first (duplicate_of, lead_id) and makes no lead, timer, event or
 *      audit entry. Two workers with the same copy at once wait on the lock (S12 AC5).
 *   3. Otherwise the customer is matched by the WhatsApp sender phone (EP-17, active customers
 *      only, S7) or, for a reply to a broadcast or to a showcase sent to one person, is that
 *      message's recipient when their phone is the sender's (S11, EP-34-S9). The lead, its fields and SLA timer, the kept files attached as `po`, the
 *      `lead_created` entry by System (<channel> intake) and the `lead.alert` event share the
 *      transaction. The audit entry holds codes and ids, never the text, a name or a phone.
 */
import { createHash } from 'node:crypto';
import {
  type IntakeChannel,
  intakeFields,
  intakePhoneLabel,
  intakeTitle,
  LEAD_DUPLICATE_WINDOW_MINUTES,
  leadAlertPayload,
  normaliseCustomerPhone,
} from '@goldsmith/shared';
import { appendAudit, SYSTEM_ACTORS } from '../audit/audit-writer.js';
import { findCustomerByPhone } from '../customers/index.js';
import { insertScoped, type ShopContext } from '../db/shop-context.js';
import { attach } from '../files/attachments.js';
import type { FileActor } from '../files/file-audit.js';
import type { StoredFileRef } from '../files/store-file.js';
import { systemActorName } from '../jobs/job-audit.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { readShopSettings } from '../settings/settings-store.js';
import { insertLead } from './lead-store.js';
export interface InboundMessageInput {
  channel: IntakeChannel;
  /** WhatsApp wamid; SES mail.messageId for email. A redelivery carries the same one. */
  providerMessageId: string;
  /** The email Message-ID header; null for WhatsApp. */
  emailMessageId: string | null;
  threadId: string | null;
  /** The WhatsApp sender in any typing (stored as "+91 98401 55504"); null for email. */
  senderPhone: string | null;
  /** The email From address; null for WhatsApp. */
  senderAddress: string | null;
  /**
   * A phone the customer wrote in the text (email only). It lands on the lead's phone when there is
   * no sender phone; it is never the sender's identity, so dedupe and customer matching ignore it.
   */
  contactPhone?: string | null;
  senderName: string | null;
  subject: string | null;
  /** When the message arrived; the lead's arrival and SLA start (S3 AC2) unless leadArrivedAt is set. */
  receivedAt: Date;
  /**
   * The lead's arrival and SLA start when it is not receivedAt: the backfill hands old messages
   * over with the backfill time, so they do not breach their SLA at once (review 2026-12-03).
   */
  leadArrivedAt?: Date;
  text: string | null;
  /** StoredFile codes of the attachments kept (EP-09 Create Inbound file), in order. */
  fileCodes: readonly string[];
  /** Lines added to the lead's message: one inboundNotKeptNote per attachment not kept (S4 AC3), and mail server warnings. */
  notKeptNotes: readonly string[];
  /** The WhatsApp OutboundMessage code replied to, when Meta names it. */
  repliedToOutboundCode: string | null;
}
export interface IntakeResult {
  leadCode: string;
  /** True when no lead was made: a repeat of a stored message or a copy linked to the first. */
  duplicate: boolean;
}
const INTAKE_ACTORS: Record<IntakeChannel, string> = {
  whatsapp: systemActorName(SYSTEM_ACTORS.whatsappIntake),
  email: systemActorName(SYSTEM_ACTORS.emailIntake),
};
const UNKNOWN_SENDER = 'Unknown sender';
/**
 * SHA-256 of the text trimmed, with runs of white space as one space, in lower case, followed by
 * the sorted attachment file codes (S12: "text plus attachment hashes"), so the same caption on a
 * different photo is not a copy. Null when there is no text: a photo alone never matches.
 */
export function intakeContentHash(text: string | null, fileCodes: readonly string[] = []): string | null {
  const normalised = (text ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (normalised === '') return null;
  const files = [...new Set(fileCodes)].sort();
  return createHash('sha256')
    .update(files.length === 0 ? normalised : `${normalised}\n${files.join('\n')}`)
    .digest('hex');
}
const nonEmpty = (text: string | null): string | null => {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};
interface StoredInbound {
  id: string;
  lead_id: string | null;
  lead_code: string | null;
}
async function leadCodeOf(tx: Tx, shop: ShopContext, leadId: string): Promise<string> {
  const { rows } = await tx.client.query<{ code: string }>('select code from leads where shop_id = $1 and id = $2', [shop.shopId, leadId]);
  return rows[0].code;
}
/** The earliest first message this one copies, or undefined. */
async function firstCopy(
  tx: Tx,
  shop: ShopContext,
  input: InboundMessageInput,
  self: string,
  sender: string,
  hash: string | null,
): Promise<{ id: string; lead_id: string } | undefined> {
  if (input.emailMessageId !== null) {
    const { rows } = await tx.client.query<{ id: string; lead_id: string }>(
      `select id, lead_id from inbound_messages
        where shop_id = $1 and channel = $2 and email_message_id = $3 and duplicate_of is null and id <> $4 and lead_id is not null
        order by received_at, created_at, id limit 1`,
      [shop.shopId, input.channel, input.emailMessageId, self],
    );
    if (rows[0]) return rows[0];
  }
  if (hash === null) return undefined;
  const { rows } = await tx.client.query<{ id: string; lead_id: string }>(
    `select id, lead_id from inbound_messages
      where shop_id = $1 and channel = $2 and coalesce(sender_phone, sender_address) = $3 and content_hash = $4
        and received_at >= $5 and duplicate_of is null and id <> $6 and lead_id is not null
      order by received_at, created_at, id limit 1`,
    [shop.shopId, input.channel, sender, hash, new Date(input.receivedAt.getTime() - LEAD_DUPLICATE_WINDOW_MINUTES * 60_000), self],
  );
  return rows[0];
}
interface Customer {
  id: string;
  code: string;
  name: string;
}
async function customerByPhone(tx: Tx, shop: ShopContext, phone: string | null): Promise<Customer | null> {
  if (phone === null) return null;
  const match = await findCustomerByPhone(tx.client, shop, phone);
  if (match === null) return null;
  const { rows } = await tx.client.query<{ id: string }>('select id from customers where shop_id = $1 and code = $2', [shop.shopId, match.id]);
  return rows[0] ? { id: rows[0].id, code: match.id, name: match.name } : null;
}
interface BroadcastReply {
  /** The broadcast a reply to a broadcast message answers. */
  broadcast: { id: string; code: string } | null;
  /** The showcase a reply to a showcase message answers (EP-34-S9 AC3). */
  showcase: { id: string; code: string } | null;
  customer: Customer | null;
}
/**
 * The broadcast or showcase a WhatsApp reply answers, and its recipient when their phone is the
 * sender's (EP-34-S9, S11). A broadcast message has source_kind 'broadcast' (source id: the BC
 * code); a showcase sent to one person has 'catalogue' (source id: the SC code).
 */
async function broadcastReplyOf(tx: Tx, shop: ShopContext, input: InboundMessageInput): Promise<BroadcastReply | null> {
  if (input.repliedToOutboundCode === null) return null;
  const { rows } = await tx.client.query<{
    source_kind: string;
    source_id: string | null;
    recipient_phone: string;
    recipient_customer_id: string | null;
  }>(
    `select source_kind, source_id, recipient_phone, recipient_customer_id from whatsapp_outbound_messages
      where shop_id = $1 and code = $2 and source_kind in ('broadcast', 'catalogue')`,
    [shop.shopId, input.repliedToOutboundCode],
  );
  const outbound = rows[0];
  if (!outbound || outbound.source_id === null) return null;
  let broadcast: { id: string; code: string } | null = null;
  let showcase: { id: string; code: string } | null = null;
  if (outbound.source_kind === 'catalogue') {
    const found = await tx.client.query<{ id: string; code: string }>('select id, code from showcases where shop_id = $1 and code = $2', [
      shop.shopId,
      outbound.source_id,
    ]);
    showcase = found.rows[0] ?? null;
  } else {
    const found = await tx.client.query<{ id: string; code: string }>(
      'select id, code from broadcasts where shop_id = $1 and (code = $2 or id::text = $2)',
      [shop.shopId, outbound.source_id],
    );
    broadcast = found.rows[0] ?? null;
  }
  if (!broadcast && !showcase) return null;
  const sender = input.senderPhone === null ? null : normaliseCustomerPhone(input.senderPhone);
  let customer: Customer | null = null;
  if (outbound.recipient_customer_id !== null && sender !== null && normaliseCustomerPhone(outbound.recipient_phone) === sender) {
    const c = await tx.client.query<Customer>(
      `select id, code, name from customers where shop_id = $1 and id = $2 and status = 'active'`,
      [shop.shopId, outbound.recipient_customer_id],
    );
    customer = c.rows[0] ?? null;
  }
  return { broadcast, showcase, customer };
}
/** The kept files by code, in the given order; a code with no live file is left out. */
async function filesOf(tx: Tx, shop: ShopContext, codes: readonly string[]): Promise<StoredFileRef[]> {
  if (codes.length === 0) return [];
  const { rows } = await tx.client.query<StoredFileRef>(
    'select id, code from stored_files where shop_id = $1 and code = any($2::text[]) and removed_at is null',
    [shop.shopId, [...codes]],
  );
  return [...new Set(codes)].flatMap((code) => rows.filter((r) => r.code === code));
}
/** Store an inbound message and make its lead, or link it to the lead it repeats. */
export async function intakeInboundMessage(tx: Tx, shop: ShopContext, now: Date, given: InboundMessageInput): Promise<IntakeResult> {
  // A phone is kept as the shop reads it ("+91 98401 55504"), on the message and the lead (S1 AC1, S3 AC1).
  const input = { ...given, senderPhone: given.senderPhone === null ? null : intakePhoneLabel(given.senderPhone) };
  const hash = intakeContentHash(input.text, input.fileCodes);
  await tx.client.query(
    `insert into inbound_messages (shop_id, channel, provider_message_id, email_message_id, thread_id, sender_phone,
       sender_address, sender_name, subject, received_at, raw_text, attachment_file_ids, not_kept_notes, content_hash)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     on conflict (shop_id, channel, provider_message_id) do nothing`,
    [
      shop.shopId,
      input.channel,
      input.providerMessageId,
      input.emailMessageId,
      input.threadId,
      input.senderPhone,
      input.senderAddress,
      input.senderName,
      input.subject,
      input.receivedAt,
      input.text,
      [...input.fileCodes],
      [...input.notKeptNotes],
      hash,
    ],
  );
  const { rows } = await tx.client.query<StoredInbound>(
    `select m.id, m.lead_id, l.code as lead_code
       from inbound_messages m left join leads l on l.shop_id = m.shop_id and l.id = m.lead_id
      where m.shop_id = $1 and m.channel = $2 and m.provider_message_id = $3
      for update of m`,
    [shop.shopId, input.channel, input.providerMessageId],
  );
  const stored = rows[0];
  if (stored.lead_code !== null) return { leadCode: stored.lead_code, duplicate: true };
  const sender = input.senderPhone ?? input.senderAddress ?? '';
  // Taken in this order by every intake, so two locks never wait on each other in a cycle.
  if (input.emailMessageId !== null) {
    await tx.client.query('select pg_advisory_xact_lock(hashtext($1))', [`${shop.shopId}|${input.channel}|mid|${input.emailMessageId}`]);
  }
  await tx.client.query('select pg_advisory_xact_lock(hashtext($1))', [`${shop.shopId}|${input.channel}|${sender}|${hash ?? ''}`]);
  const first = await firstCopy(tx, shop, input, stored.id, sender, hash);
  if (first) {
    await tx.client.query('update inbound_messages set duplicate_of = $3, lead_id = $4 where shop_id = $1 and id = $2', [
      shop.shopId,
      stored.id,
      first.id,
      first.lead_id,
    ]);
    return { leadCode: await leadCodeOf(tx, shop, first.lead_id), duplicate: true };
  }
  const reply = input.channel === 'whatsapp' ? await broadcastReplyOf(tx, shop, input) : null;
  const customer = reply?.customer ?? (input.channel === 'whatsapp' ? await customerByPhone(tx, shop, input.senderPhone) : null);
  const customerName = customer?.name ?? nonEmpty(input.senderName) ?? UNKNOWN_SENDER;
  const { fields, confidence } = intakeFields({ text: input.text, customerName, matched: customer !== null });
  const senderLabel =
    input.channel === 'whatsapp' ? (input.senderPhone ?? UNKNOWN_SENDER) : (nonEmpty(input.senderName) ?? input.senderAddress ?? UNKNOWN_SENDER);
  const title = intakeTitle({
    channel: input.channel,
    subject: input.subject,
    senderLabel,
    hasText: nonEmpty(input.text) !== null,
    matchedName: customer?.name ?? null,
    broadcastReply: reply !== null,
  });
  const message = [nonEmpty(input.text), ...input.notKeptNotes].filter((line): line is string => line !== null && line !== '').join('\n');
  const { settings } = await readShopSettings(tx.client, shop);
  const lead = await insertLead(tx, shop, {
    source: input.channel,
    state: 'needs_glance',
    confidence,
    title,
    arrivedAt: input.leadArrivedAt ?? input.receivedAt,
    customerName,
    phone: input.senderPhone ?? (input.contactPhone ? intakePhoneLabel(input.contactPhone) : null),
    customerId: customer?.id ?? null,
    message: message === '' ? null : message,
    neededBy: null,
    takenBy: null,
    note: null,
    slaLimitHours: settings.leadSlaHours,
    items: [],
    broadcastId: reply?.broadcast?.id ?? null,
    showcaseId: reply?.showcase?.id ?? null,
  });
  if (reply?.broadcast && reply.customer) {
    // The recipient's first reply is kept: a second reply finds replied_at set and changes nothing (EP-34-S9).
    await tx.client.query(
      `update broadcast_recipients set replied_at = $4, lead_id = $5
        where shop_id = $1 and broadcast_id = $2 and customer_id = $3 and replied_at is null`,
      [shop.shopId, reply.broadcast.id, reply.customer.id, input.receivedAt, lead.id],
    );
  }
  for (const [position, field] of fields.entries()) {
    await insertScoped(tx.client, shop, 'lead_fields', {
      lead_id: lead.id,
      position,
      field_key: field.key,
      label: field.label,
      value: field.value,
      flagged: field.flagged,
    });
  }
  const actor: FileActor = { id: null, name: INTAKE_ACTORS[input.channel], role: 'system' };
  const files = await filesOf(tx, shop, input.fileCodes);
  for (const file of files) {
    await attach(tx, shop, actor, now, { file, ownerType: 'lead', ownerId: lead.code, role: 'po' }, 'po_attachment_stored');
  }
  await tx.client.query('update inbound_messages set lead_id = $3 where shop_id = $1 and id = $2', [shop.shopId, stored.id, lead.id]);
  await appendAudit(tx.client, {
    shopId: shop.shopId,
    at: now,
    actor: { kind: 'system', name: actor.name },
    kind: 'lead_created',
    entityType: 'lead',
    entityId: lead.code,
    ref: lead.code,
    summary: `Lead ${lead.code} created`,
    before: null,
    after: {
      source: input.channel,
      state: 'needs_glance',
      inboundMessageId: stored.id,
      customerId: customer?.code ?? null,
      broadcastId: reply?.broadcast?.code ?? null,
      // Only a reply to a showcase carries the key, so the entry of every other lead keeps its shape.
      ...(reply?.showcase ? { showcaseId: reply.showcase.code } : {}),
      attachmentFileIds: files.map((f) => f.code),
    },
  });
  await emitLiveEvent(tx, shop, 'lead.alert', {
    entityId: lead.code,
    entityVersion: lead.version,
    at: now,
    payload: leadAlertPayload({ state: 'needs_glance', source: input.channel, arrived: true }),
  });
  return { leadCode: lead.code, duplicate: false };
}
