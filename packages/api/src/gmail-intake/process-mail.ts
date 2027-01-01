/**
 * Message processing (Gmail lead automation, design 2.7 and 2.8; FR4, FR7 to FR10): one mail goes
 * through the gates, the thread check and the classifier, and then becomes a lead through
 * `intakeInboundMessage`, a follow-up on its thread's lead, or nothing. It runs in the caller's
 * transaction and knows nothing about Gmail: it reads only an `InboundMail`. Every write is
 * idempotent by message id. A mail that is ignored writes nothing anywhere (FR9).
 */
import type { ShopContext } from '../db/shop-context.js';
import { type InboundMessageInput, intakeInboundMessage } from '../leads/intake.js';
import { addThreadFollowUp, findLeadByThread } from '../leads/thread-follow-up.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { type GateReason, gateVerdict } from './mail-gates.js';
import { extractPhone, stripQuotedReply } from './mail-text.js';
import type { LeadClassifier } from './lead-classifier.js';
import type { InboundMail } from './mailbox-source.js';
export interface ProcessMailDeps {
  classifier: LeadClassifier;
  /** The configured mailbox address (lower case). */
  mailbox: string;
}
export type MailOutcome =
  | { outcome: 'lead_created'; leadCode: string }
  | { outcome: 'follow_up_added'; leadCode: string }
  | { outcome: 'duplicate' }
  | { outcome: 'ignored'; reason: GateReason | 'not_lead' };
const MAX_NAME = 200;
const MAX_SUBJECT = 300;
const MAX_LEAD_TEXT = 20_000;
/** The classifier sees at most this much of the new text. */
const MAX_CLASSIFIER_TEXT = 5_000;
/** A mail older than this gets the run time as its lead's arrival, so it does not breach its SLA at once. */
const OLD_MAIL_MINUTES = 60;
const THREAD_PREFIX = 'gmail:';
const clean = (text: string | null): string => (text ?? '').replaceAll('\0', '').trim();
const orNull = (text: string): string | null => (text === '' ? null : text);
function inboundInput(mail: InboundMail, address: string, text: string, now: Date): InboundMessageInput {
  const attachmentNote =
    mail.attachmentCount > 0 ? [`The email had ${mail.attachmentCount} attachment${mail.attachmentCount === 1 ? '' : 's'}; they were not imported.`] : [];
  const old = now.getTime() - mail.receivedAt.getTime() > OLD_MAIL_MINUTES * 60_000;
  return {
    channel: 'email',
    providerMessageId: `${THREAD_PREFIX}${mail.messageId}`,
    emailMessageId: mail.rfcMessageId,
    threadId: `${THREAD_PREFIX}${mail.threadId}`,
    senderPhone: null,
    senderAddress: address,
    contactPhone: extractPhone(text),
    senderName: (orNull(clean(mail.from.name)) ?? address).slice(0, MAX_NAME),
    subject: orNull(clean(mail.subject).slice(0, MAX_SUBJECT)),
    receivedAt: mail.receivedAt,
    ...(old ? { leadArrivedAt: now } : {}),
    text: orNull(text.slice(0, MAX_LEAD_TEXT)),
    fileCodes: [],
    notKeptNotes: attachmentNote,
    repliedToOutboundCode: null,
  };
}
export async function processInboundMail(tx: Tx, shop: ShopContext, now: Date, mail: InboundMail, deps: ProcessMailDeps): Promise<MailOutcome> {
  const gate = gateVerdict(mail, deps.mailbox);
  if (gate !== null) return { outcome: 'ignored', reason: gate };
  // Taken before any lock intakeInboundMessage takes, and never after one, so locks never wait in a cycle.
  await tx.client.query('select pg_advisory_xact_lock(hashtext($1))', [`${shop.shopId}|email|gmail-thread|${mail.threadId}`]);
  const address = (mail.from.address ?? '').trim().toLowerCase();
  const text = stripQuotedReply(clean(mail.text));
  const input = inboundInput(mail, address, text, now);
  const threadLead = await findLeadByThread(tx, shop, 'email', `${THREAD_PREFIX}${mail.threadId}`);
  if (threadLead !== null) {
    // A reply such as "yes, please send photos" has no keyword, so the classifier is not asked.
    const { duplicate } = await addThreadFollowUp(tx, shop, now, { lead: threadLead, input });
    return duplicate ? { outcome: 'duplicate' } : { outcome: 'follow_up_added', leadCode: threadLead.leadCode };
  }
  const verdict = await deps.classifier.classify({
    subject: orNull(clean(mail.subject).slice(0, MAX_SUBJECT)),
    text: orNull(text.slice(0, MAX_CLASSIFIER_TEXT)),
    fromAddress: address,
  });
  if (!verdict.isLead) return { outcome: 'ignored', reason: 'not_lead' };
  const { leadCode, duplicate } = await intakeInboundMessage(tx, shop, now, input);
  return duplicate ? { outcome: 'duplicate' } : { outcome: 'lead_created', leadCode };
}
