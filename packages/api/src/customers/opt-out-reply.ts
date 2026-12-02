/**
 * The WhatsApp opt-out reply (EP-39-S5, local part). The EP-12 webhook calls this in its own
 * transaction for each verified inbound message (wiring is FU-101). A message that is a whole
 * opt-out word writes one `opt_out` entry through recordConsentEvent, from System (WhatsApp
 * intake), with the inbound message id as the evidence reference and the audit entry's ref. It
 * never writes `customers.opted_in` itself.
 *
 * Answers:
 *   - not_opt_out: not an opt-out word; the caller passes the message on to lead intake.
 *   - duplicate: an entry with this message id exists (the provider delivered it twice).
 *   - no_customer: no active customer holds the sender's phone; nothing is written.
 *   - already_opted_out: the customer is not opted in; nothing is written.
 *   - opted_out: the entry, the opted_in copy and the audit entry were written.
 * A concurrent second copy of the same message is refused by the unique (shop, evidence_ref) index.
 */
import { isOptOutReply } from '@goldsmith/shared';
import type pg from 'pg';
import { SYSTEM_ACTORS } from '../audit/audit-writer.js';
import type { ShopContext } from '../db/shop-context.js';
import { findCustomerByPhone } from './customer-store.js';
import { recordConsentEvent } from './record-consent.js';

export interface OptOutReply {
  fromPhone: string;
  text: string;
  /** The provider's inbound message id. */
  messageId: string;
  /** When the message was received (server clock). */
  at: Date;
  /** The configured opt-out words (config.whatsappOptOutWords). */
  words: readonly string[];
}

export type OptOutReplyOutcome = 'not_opt_out' | 'duplicate' | 'no_customer' | 'already_opted_out' | 'opted_out';

export async function recordOptOutReply(
  client: pg.PoolClient,
  shop: ShopContext,
  { fromPhone, text, messageId, at, words }: OptOutReply,
): Promise<OptOutReplyOutcome> {
  if (!isOptOutReply(text, words)) return 'not_opt_out';
  const seen = await client.query('select 1 from consent_events where shop_id = $1 and evidence_ref = $2 limit 1', [
    shop.shopId,
    messageId,
  ]);
  if (seen.rows.length > 0) return 'duplicate';
  const match = await findCustomerByPhone(client, shop, fromPhone);
  if (match === null) return 'no_customer';
  const { rows } = await client.query<{ id: string; code: string }>(
    `select id, code from customers
      where shop_id = $1 and code = $2 and status = 'active'
      for no key update`,
    [shop.shopId, match.id],
  );
  const customer = rows[0];
  if (!customer) return 'no_customer';
  const outcome = await recordConsentEvent(client, shop, {
    customerId: customer.id,
    customerCode: customer.code,
    kind: 'opt_out',
    source: 'whatsapp_reply',
    actor: { kind: 'system', name: SYSTEM_ACTORS.whatsappIntake },
    at,
    evidenceRef: messageId,
  });
  return outcome.recorded ? 'opted_out' : 'already_opted_out';
}
