/**
 * Sender identities (EP-12-S1 AC5): every number listed in WHATSAPP_SENDERS exists as a row with
 * its display name, phone and Meta phone number id, upserted at start. A send names a sender by
 * display name or takes the default sender (WHATSAPP_PHONE_NUMBER_ID); an unknown name is refused.
 */
import type pg from 'pg';
import type { WhatsAppSenderConfig } from '../config.js';
import type { ShopContext } from '../db/shop-context.js';
type Queryable = pg.Pool | pg.PoolClient;
export interface SenderIdentity {
  id: string;
  displayName: string;
  phoneE164: string;
  providerAccountRef: string;
}
/** Insert or refresh one row per configured sender, matched by provider account reference. */
export async function syncSenderIdentities(client: Queryable, shop: ShopContext, senders: readonly WhatsAppSenderConfig[]): Promise<void> {
  for (const s of senders) {
    await client.query(
      `insert into whatsapp_sender_identities (shop_id, display_name, phone_e164, provider_account_ref)
       values ($1, $2, $3, $4)
       on conflict (shop_id, provider_account_ref)
       do update set display_name = excluded.display_name, phone_e164 = excluded.phone_e164, updated_at = now()`,
      [shop.shopId, s.displayName, s.phoneE164, s.providerAccountRef],
    );
  }
}
export const unknownSenderSentence = (name: string): string => `The WhatsApp sender ${name} is not set up.`;
export const NO_SENDER = 'No WhatsApp sender is set up, so this message was not sent.';
/**
 * The sender a send uses: the one named, else the default (by provider account reference), else
 * the only or first configured one. Returns the refusal sentence when there is none.
 */
export async function resolveSender(
  client: Queryable,
  shop: ShopContext,
  { displayName, defaultRef }: { displayName?: string; defaultRef?: string },
): Promise<SenderIdentity | { refused: string }> {
  const { rows } = await client.query<{ id: string; display_name: string; phone_e164: string; provider_account_ref: string }>(
    `select id, display_name, phone_e164, provider_account_ref from whatsapp_sender_identities
      where shop_id = $1
        and ($2::text is null or display_name = $2)
      order by (provider_account_ref = $3) desc nulls last, created_at, id
      limit 1`,
    [shop.shopId, displayName ?? null, defaultRef ?? null],
  );
  const row = rows[0];
  if (!row) return { refused: displayName === undefined ? NO_SENDER : unknownSenderSentence(displayName) };
  return { id: row.id, displayName: row.display_name, phoneE164: row.phone_e164, providerAccountRef: row.provider_account_ref };
}
