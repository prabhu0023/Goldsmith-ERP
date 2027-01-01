/**
 * Thread follow-up (Gmail lead automation, design 2.10; FR8): one lead for each conversation. When a
 * message arrives in a thread that already has a lead, no lead and no notification are made. The
 * message is stored linked to that lead, its new text is appended to the lead's message under a
 * dated heading, one `lead_follow_up_added` entry is written and a live event refreshes open
 * screens. It is channel-neutral: the caller passes the text with quoted history already removed.
 * A follow-up never changes the lead's state, reopens nothing and resets no SLA timer. The audit
 * entry holds codes and ids, never the text, a name or an address.
 */
import { leadAlertPayload } from '@goldsmith/shared';
import type { IntakeChannel, Lead, LeadState } from '@goldsmith/shared';
import { appendAudit, SYSTEM_ACTORS } from '../audit/audit-writer.js';
import type { ShopContext } from '../db/shop-context.js';
import { systemActorName } from '../jobs/job-audit.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { type InboundMessageInput, intakeContentHash } from './intake.js';
export interface ThreadLead {
  /** leads.id (uuid). */
  leadId: string;
  /** The lead's code, LD-2026-001. */
  leadCode: string;
}
/** A follow-up adds at most this much text to the lead's message. */
export const FOLLOW_UP_MAX_CHARS = 2_000;
/** The lead's whole message stops growing at this length; later follow-ups are still recorded. */
export const LEAD_MESSAGE_MAX_CHARS = 50_000;
const TRUNCATED_TAIL = ' ...';
/** The lead of the earliest stored message of a thread that has one, or null. */
export async function findLeadByThread(tx: Tx, shop: ShopContext, channel: IntakeChannel, threadKey: string): Promise<ThreadLead | null> {
  const { rows } = await tx.client.query<{ id: string; code: string }>(
    `select l.id, l.code
       from inbound_messages m join leads l on l.shop_id = m.shop_id and l.id = m.lead_id
      where m.shop_id = $1 and m.channel = $2 and m.thread_id = $3 and m.lead_id is not null
      order by m.received_at, m.created_at, m.id limit 1`,
    [shop.shopId, channel, threadKey],
  );
  return rows[0] ? { leadId: rows[0].id, leadCode: rows[0].code } : null;
}
export interface FollowUpResult {
  /** True when the message was stored before: nothing was changed. */
  duplicate: boolean;
}
/** "14 Dec 2026, 10:42" in Asia/Kolkata. */
function shopDateTime(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('day')} ${part('month')} ${part('year')}, ${part('hour')}:${part('minute')}`;
}
function capped(text: string): string {
  return text.length <= FOLLOW_UP_MAX_CHARS ? text : `${text.slice(0, FOLLOW_UP_MAX_CHARS - TRUNCATED_TAIL.length)}${TRUNCATED_TAIL}`;
}
/** Store `input` on `lead` as a follow-up, in the caller's transaction. Repeating a stored message changes nothing. */
export async function addThreadFollowUp(
  tx: Tx,
  shop: ShopContext,
  now: Date,
  given: { lead: ThreadLead; input: InboundMessageInput },
): Promise<FollowUpResult> {
  const { lead, input } = given;
  const inserted = await tx.client.query<{ id: string }>(
    `insert into inbound_messages (shop_id, channel, provider_message_id, email_message_id, thread_id, sender_phone,
       sender_address, sender_name, subject, received_at, raw_text, attachment_file_ids, not_kept_notes, content_hash, lead_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
     on conflict (shop_id, channel, provider_message_id) do nothing
     returning id`,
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
      intakeContentHash(input.text, input.fileCodes),
      lead.leadId,
    ],
  );
  if (inserted.rows.length === 0) return { duplicate: true };
  const text = input.text?.trim() ?? '';
  if (text !== '') {
    // The cap is checked in the update, so two follow-ups never push the message past it together.
    await tx.client.query(
      `update leads
          set message = coalesce(message || E'\\n\\n', '') || $3 || E'\\n' || $4
        where shop_id = $1 and id = $2 and coalesce(char_length(message), 0) < $5`,
      [shop.shopId, lead.leadId, `--- Follow-up ${shopDateTime(input.receivedAt)} ---`, capped(text), LEAD_MESSAGE_MAX_CHARS],
    );
  }
  const { rows } = await tx.client.query<{ state: LeadState; source: Lead['source']; version: number }>(
    'select state, source, version from leads where shop_id = $1 and id = $2',
    [shop.shopId, lead.leadId],
  );
  const current = rows[0];
  await appendAudit(tx.client, {
    shopId: shop.shopId,
    at: now,
    actor: { kind: 'system', name: systemActorName(SYSTEM_ACTORS.emailIntake) },
    kind: 'lead_follow_up_added',
    entityType: 'lead',
    entityId: lead.leadCode,
    ref: lead.leadCode,
    summary: `Customer wrote again on lead ${lead.leadCode}`,
    before: null,
    after: { inboundMessageId: inserted.rows[0].id },
  });
  await emitLiveEvent(tx, shop, 'lead.alert', {
    entityId: lead.leadCode,
    entityVersion: current.version,
    at: now,
    payload: leadAlertPayload({ state: current.state, source: current.source, arrived: false }),
  });
  return { duplicate: false };
}
