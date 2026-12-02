/**
 * Outbound WhatsApp sends (EP-12-S3, S4, S5, S11, S12). Internal functions only: no contract
 * operation reaches them, so no browser session can send (S3 AC6, S4 AC4). Callers are EP-11
 * (whatsAppNotificationSender below), EP-25, EP-33 and EP-34 server code.
 *
 * A send runs, in order:
 *   1. the checks that refuse without a provider call or a stored row: the template is approved,
 *      the values match its variables and every secret position carries { secret, reference }
 *      (S3 AC3, AC4, S11), the sender exists (S1 AC5), the recipient's phone and, for a customer,
 *      `opted_in` read now, at send time (S5); a session message also needs an open window and
 *      no price in its text (S4);
 *   2. the claim: a queued row in its own transaction. Its idempotency key is unique among rows
 *      that did not fail, so a repeat of a sent key returns the first result and calls nobody
 *      (S3 AC5), and a retry after a failure adds a new row (S12 AC2);
 *      A row still queued after STALE_QUEUED_MS (the provider timeout plus a margin) was left by a
 *      process that died or could not record the outcome; the next claim with its key marks it
 *      failed and claims a new row, so the key is never blocked for good;
 *   3. the provider call with the plain values (secrets only in memory), then the row sent, or
 *      failed with a redacted reason that names the template; on the caller's last attempt the
 *      failure goes to the alerting hook with message id, template name and error code only
 *      (S12 AC3).
 * Stored variables hold plain values and { ref } for a secret, never the secret (S11 AC1).
 */
import { holdsPrice, type RecipientType, templateVariableCount } from '@goldsmith/shared';
import type pg from 'pg';
import { nextCode } from '../db/codes.js';
import { loadShopContext, type ShopContext } from '../db/shop-context.js';
import { withTransaction } from '../db/transaction.js';
import type { WhatsAppMessage, WhatsAppSender } from '../notifications/whatsapp-sender.js';
import type { Clock } from '../pipeline/server-clock.js';
import { DEFAULT_META_TIMEOUT_MS } from './meta-cloud-provider.js';
import { type WhatsAppProvider, WhatsAppProviderError } from './provider.js';
import { resolveSender, type SenderIdentity } from './sender-identities.js';
import { redactWhatsAppText } from './whatsapp-redact.js';
/** What a final failure hands to alerting (EP-37 fills the hook in): no phone, text or values. */
export interface OutboundFailure {
  shopId: string;
  /** The message's code, e.g. WA-2026-00042. */
  messageId: string;
  /** Null for a session message. */
  templateName: string | null;
  /** timeout, unavailable, rejected, or Meta's error code. */
  errorCode: string;
}
export interface OutboundDeps {
  pool: pg.Pool;
  provider: WhatsAppProvider;
  clock: Clock;
  /** The default sender's provider account reference (WHATSAPP_PHONE_NUMBER_ID). */
  defaultSenderRef?: string;
  /** Gets only codes and outcomes, never a phone, text or value. */
  log?: (line: string) => void;
  reportFailure?: (failure: OutboundFailure) => void | Promise<void>;
}
/** A secret value (the owner edit code): sent as `secret`, stored as `{ ref: reference }`. */
export interface SecretParam {
  secret: string;
  /** The token record's id (EP-25), never the token. */
  reference: string;
}
export type TemplateParam = string | SecretParam;
export interface Recipient {
  type: RecipientType;
  id: string;
}
export const SOURCE_KINDS = ['notification', 'broadcast', 'wish', 'edit_token', 'catalogue', 'reply'] as const;
export interface SendSource {
  kind: (typeof SOURCE_KINDS)[number];
  /** The asking record's code, e.g. NT-2026-00042. */
  id: string;
  requestedByUserId?: string;
}
export type RefusalReason =
  | 'template_not_approved'
  | 'variables_missing'
  | 'sender_unknown'
  | 'no_phone'
  | 'consent_off'
  | 'window_closed'
  | 'price_in_text';
export type SendResult =
  | { status: 'sent'; messageId: string; providerMessageId: string; repeated: boolean }
  | { status: 'refused'; reason: RefusalReason; message: string }
  | { status: 'failed'; messageId: string; reason: string };
export interface SendTemplateInput {
  templateName: string;
  recipient: Recipient;
  /** A display name of WHATSAPP_SENDERS; the default sender when unset. */
  sender?: string;
  /** Values for {{1}}…{{n}} in order. */
  params: readonly TemplateParam[];
  idempotencyKey?: string;
  source?: SendSource;
  /** Whether a failure is the caller's last attempt (then it is reported). Default true. */
  finalAttempt?: boolean;
}
export interface SendSessionInput {
  recipient: Recipient;
  text: string;
  sender?: string;
  idempotencyKey?: string;
  source?: SendSource;
  finalAttempt?: boolean;
}
export const CONSENT_OFF = 'This customer has not agreed to WhatsApp messages, so nothing was sent.';
export const WINDOW_CLOSED = 'The conversation with this number has closed, so only an approved template can be sent.';
export const SESSION_PRICE = 'WhatsApp messages in v1 carry no price.';
export const NO_PHONE = 'This person has no WhatsApp number, so nothing was sent.';
export const SEND_RUNNING = 'A WhatsApp send with this key is still running.';
/** How long a queued row may wait for its outcome before a later claim with its key gives it up. */
export const STALE_QUEUED_MS = DEFAULT_META_TIMEOUT_MS + 50_000;
export const STALE_QUEUED_REASON = 'No outcome was recorded for this send in time, so it was given up and sent again.';
export const notApprovedSentence = (name: string): string =>
  `The WhatsApp template ${name} is not approved yet, so this message was not sent.`;
const refuse = (reason: RefusalReason, message: string): SendResult => ({ status: 'refused', reason, message });
const isSecret = (p: TemplateParam): p is SecretParam => typeof p === 'object' && p !== null;
const plusDigits = (phone: string): string => `+${phone.replace(/[^0-9]/g, '')}`;
/** The recipient's phone now, and for a customer the consent read at this moment (S5). */
async function recipientPhone(pool: pg.Pool, shop: ShopContext, recipient: Recipient): Promise<string | SendResult> {
  if (recipient.type === 'customer') {
    const { rows } = await pool.query<{ phone: string | null; opted_in: boolean; status: string }>(
      'select phone, opted_in, status from customers where shop_id = $1 and id = $2',
      [shop.shopId, recipient.id],
    );
    const c = rows[0];
    if (c?.status !== 'active' || !c.opted_in) return refuse('consent_off', CONSENT_OFF);
    if (!c.phone) return refuse('no_phone', NO_PHONE);
    return plusDigits(c.phone);
  }
  const { rows } = await pool.query<{ phone_e164: string | null }>(
    "select phone_e164 from users where shop_id = $1 and id = $2 and status <> 'deactivated'",
    [shop.shopId, recipient.id],
  );
  const phone = rows[0]?.phone_e164;
  return phone ? plusDigits(phone) : refuse('no_phone', NO_PHONE);
}
interface Claim {
  recipient: Recipient;
  phone: string;
  sender: SenderIdentity;
  templateId: string | null;
  variables: unknown[];
  sessionText: string | null;
  idempotencyKey?: string;
  source?: SendSource;
}
type Claimed = { kind: 'claimed'; id: string; code: string } | { kind: 'done'; result: SendResult };
/** The queued row, committed at once; or the earlier row with the same key (S3 AC5). */
async function claim(deps: OutboundDeps, shop: ShopContext, c: Claim): Promise<Claimed> {
  const now = deps.clock.now();
  return withTransaction(deps.pool, async (client) => {
    if (c.idempotencyKey !== undefined) {
      await client.query(
        `update whatsapp_outbound_messages set status = 'failed', failure_reason = $4
          where shop_id = $1 and idempotency_key = $2 and status = 'queued' and created_at < $3`,
        [shop.shopId, c.idempotencyKey, new Date(now.getTime() - STALE_QUEUED_MS), STALE_QUEUED_REASON],
      );
    }
    const code = await nextCode(client, shop, { table: 'whatsapp_outbound_messages', prefix: `WA-${now.getUTCFullYear()}`, pad: 5 });
    const { rows } = await client.query<{ id: string }>(
      `insert into whatsapp_outbound_messages (shop_id, code, recipient_type, recipient_user_id, recipient_customer_id, recipient_phone,
         sender_identity_id, template_id, session, variables, session_text, status, created_at, source_kind, source_id,
         requested_by_user_id, idempotency_key)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $8::uuid is null, $9, $10, 'queued', $11, $12, $13, $14, $15)
       on conflict (shop_id, idempotency_key) where idempotency_key is not null and status <> 'failed' do nothing
       returning id`,
      [
        shop.shopId,
        code,
        c.recipient.type,
        c.recipient.type === 'user' ? c.recipient.id : null,
        c.recipient.type === 'customer' ? c.recipient.id : null,
        c.phone,
        c.sender.id,
        c.templateId,
        JSON.stringify(c.variables),
        c.sessionText,
        now,
        c.source?.kind ?? null,
        c.source?.id ?? null,
        c.source?.requestedByUserId ?? null,
        c.idempotencyKey ?? null,
      ],
    );
    if (rows[0]) return { kind: 'claimed', id: rows[0].id, code };
    const earlier = await client.query<{ code: string; status: string; provider_message_id: string | null }>(
      `select code, status, provider_message_id from whatsapp_outbound_messages
        where shop_id = $1 and idempotency_key = $2 and status <> 'failed'`,
      [shop.shopId, c.idempotencyKey],
    );
    const row = earlier.rows[0];
    if (!row || row.status === 'queued' || row.provider_message_id === null) throw new Error(SEND_RUNNING);
    return {
      kind: 'done',
      result: { status: 'sent', messageId: row.code, providerMessageId: row.provider_message_id, repeated: true },
    };
  });
}
/** The stored failure reason: timeout, or the redacted provider answer naming the template (S12 AC1, AC5). */
function failureOf(err: unknown, templateName: string | null, secrets: readonly string[]): { reason: string; errorCode: string } {
  if (err instanceof WhatsAppProviderError) {
    if (err.kind === 'timeout') return { reason: 'timeout', errorCode: 'timeout' };
    const what = templateName === null ? 'The session message' : `The WhatsApp template ${templateName}`;
    const code = err.providerCode === undefined ? '' : ` (provider error ${err.providerCode})`;
    const verb = err.kind === 'rejected' ? 'was refused by the provider' : 'could not be sent: provider unavailable';
    return {
      reason: `${what} ${verb}${code}: ${redactWhatsAppText(err.message, secrets)}`,
      errorCode: err.providerCode === undefined ? err.kind : String(err.providerCode),
    };
  }
  return { reason: redactWhatsAppText(err, secrets), errorCode: 'unavailable' };
}
/** Call the provider for a claimed row and record the outcome. */
async function deliver(
  deps: OutboundDeps,
  shop: ShopContext,
  claimed: { id: string; code: string },
  templateName: string | null,
  secrets: readonly string[],
  finalAttempt: boolean,
  call: () => Promise<{ providerMessageId: string }>,
): Promise<SendResult> {
  const log = deps.log ?? console.log;
  let providerMessageId: string;
  try {
    ({ providerMessageId } = await call());
  } catch (err) {
    const { reason, errorCode } = failureOf(err, templateName, secrets);
    await deps.pool.query(
      `update whatsapp_outbound_messages set status = 'failed', failure_reason = $3
        where shop_id = $1 and id = $2 and status = 'queued'`,
      [shop.shopId, claimed.id, reason],
    );
    log(`[whatsapp] ${claimed.code} failed (${errorCode})`);
    if (finalAttempt) {
      const report =
        deps.reportFailure ??
        ((f: OutboundFailure) => log(`[whatsapp] send failed for good: ${f.messageId} ${f.templateName ?? 'session'} ${f.errorCode}`));
      try {
        await report({ shopId: shop.shopId, messageId: claimed.code, templateName, errorCode });
      } catch (hookErr) {
        log(`[whatsapp] failure hook failed: ${redactWhatsAppText(hookErr, secrets)}`);
      }
    }
    return { status: 'failed', messageId: claimed.code, reason };
  }
  await deps.pool.query(
    `update whatsapp_outbound_messages set status = 'sent', sent_at = $3, provider_message_id = $4
      where shop_id = $1 and id = $2 and status = 'queued'`,
    [shop.shopId, claimed.id, deps.clock.now(), providerMessageId],
  );
  log(`[whatsapp] ${claimed.code} sent`);
  return { status: 'sent', messageId: claimed.code, providerMessageId, repeated: false };
}
/** Send Template message (EP-12-S3). */
export async function sendTemplateMessage(deps: OutboundDeps, shop: ShopContext, input: SendTemplateInput): Promise<SendResult> {
  const { rows } = await deps.pool.query<{ id: string; name: string; language: string; body: string; secret_variables: number[]; status: string }>(
    'select id, name, language, body, secret_variables, status from whatsapp_templates where shop_id = $1 and name = $2',
    [shop.shopId, input.templateName],
  );
  const template = rows[0];
  if (template?.status !== 'approved') return refuse('template_not_approved', notApprovedSentence(input.templateName));
  const count = templateVariableCount(template.body);
  if (input.params.length !== count) {
    return refuse(
      'variables_missing',
      `The WhatsApp template ${template.name} needs ${count} values, not ${input.params.length}, so this message was not sent.`,
    );
  }
  const plainAtSecret = template.secret_variables.find((n) => !isSecret(input.params[n - 1]));
  if (plainAtSecret !== undefined) {
    return refuse(
      'variables_missing',
      `The WhatsApp template ${template.name} needs a token reference for {{${plainAtSecret}}}, so this message was not sent.`,
    );
  }
  const sender = await resolveSender(deps.pool, shop, { displayName: input.sender, defaultRef: deps.defaultSenderRef });
  if ('refused' in sender) return refuse('sender_unknown', sender.refused);
  const phone = await recipientPhone(deps.pool, shop, input.recipient);
  if (typeof phone !== 'string') return phone;
  const secrets = input.params.filter(isSecret).map((p) => p.secret);
  const claimed = await claim(deps, shop, {
    recipient: input.recipient,
    phone,
    sender,
    templateId: template.id,
    variables: input.params.map((p) => (isSecret(p) ? { ref: p.reference } : p)),
    sessionText: null,
    idempotencyKey: input.idempotencyKey,
    source: input.source,
  });
  if (claimed.kind === 'done') return claimed.result;
  return deliver(deps, shop, claimed, template.name, secrets, input.finalAttempt ?? true, () =>
    deps.provider.sendTemplate({
      from: sender.providerAccountRef,
      to: phone,
      templateName: template.name,
      language: template.language,
      params: input.params.map((p) => (isSecret(p) ? p.secret : p)),
    }),
  );
}
/** Send Session message (EP-12-S4): free text inside the window the customer's last message opened. */
export async function sendSessionMessage(deps: OutboundDeps, shop: ShopContext, input: SendSessionInput): Promise<SendResult> {
  if (holdsPrice(input.text)) return refuse('price_in_text', SESSION_PRICE);
  const phone = await recipientPhone(deps.pool, shop, input.recipient);
  if (typeof phone !== 'string') return phone;
  const { rows } = await deps.pool.query<{ ends: Date | null }>(
    'select max(window_ends_at) as ends from whatsapp_inbound_messages where shop_id = $1 and sender_phone = $2',
    [shop.shopId, phone],
  );
  const ends = rows[0]?.ends;
  if (!ends || ends.getTime() <= deps.clock.now().getTime()) return refuse('window_closed', WINDOW_CLOSED);
  const sender = await resolveSender(deps.pool, shop, { displayName: input.sender, defaultRef: deps.defaultSenderRef });
  if ('refused' in sender) return refuse('sender_unknown', sender.refused);
  const claimed = await claim(deps, shop, {
    recipient: input.recipient,
    phone,
    sender,
    templateId: null,
    variables: [],
    sessionText: input.text,
    idempotencyKey: input.idempotencyKey,
    source: input.source,
  });
  if (claimed.kind === 'done') return claimed.result;
  return deliver(deps, shop, claimed, null, [], input.finalAttempt ?? true, () =>
    deps.provider.sendText({ from: sender.providerAccountRef, to: phone, text: input.text }),
  );
}
/**
 * EP-11's WhatsApp sender in whatsapp mode (EP-11-S13, FU-049): a notice goes out as its Meta
 * template to the recipient user, keyed `notify:<code>` with the notice as source, so a receipt
 * for the provider id updates both rows. A refusal or failure throws the redacted reason, so
 * notify-deliver records the attempt and retries (S12 AC1).
 */
export function whatsAppNotificationSender(deps: OutboundDeps): WhatsAppSender {
  return {
    async send(message: WhatsAppMessage) {
      const context = message.context;
      if (!context) throw new Error('A WhatsApp notice needs its notification context');
      const shop = await loadShopContext(deps.pool, context.shopId);
      const result = await sendTemplateMessage(deps, shop, {
        templateName: message.templateRef,
        recipient: { type: 'user', id: context.recipientUserId },
        params: message.params ?? [],
        idempotencyKey: context.idempotencyKey,
        source: { kind: 'notification', id: context.notificationCode },
        finalAttempt: context.finalAttempt,
      });
      if (result.status === 'sent') return { providerMessageId: result.providerMessageId };
      throw new Error(result.status === 'refused' ? result.message : result.reason);
    },
  };
}
