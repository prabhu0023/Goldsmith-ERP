/**
 * What an approved deletion request erases (EP-39-S9), fixed when the owner approves it so a
 * retried run still finds the records after the phone has been cleared. Ids only, no values.
 *
 * Leads hold no customer id yet (EP-28), so a lead is linked to the customer by phone: the last
 * 10 digits of the lead's phone, whatever its typing, equal those of the customer's. The files
 * are those attached to the linked leads (PO copies, WhatsApp images), and those kept on the
 * leads' intake messages (EP-29, a copy's files are not attached), not yet removed.
 */
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
export interface DeletionTargets {
  customerId: string;
  leadIds: string[];
  fileIds: string[];
}
/** The last 10 digits of a phone, or null when it has fewer. */
export function lastTenDigits(phone: string | null): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
}
export async function deletionTargets(
  client: pg.PoolClient,
  shop: ShopContext,
  customer: { id: string; phone: string | null },
): Promise<DeletionTargets> {
  const key = lastTenDigits(customer.phone);
  if (key === null) return { customerId: customer.id, leadIds: [], fileIds: [] };
  const { rows: leads } = await client.query<{ id: string }>(
    `select id from leads
      where shop_id = $1 and phone is not null and right(regexp_replace(phone, '\\D', '', 'g'), 10) = $2
        and length(regexp_replace(phone, '\\D', '', 'g')) >= 10
      order by code`,
    [shop.shopId, key],
  );
  const leadIds = leads.map((l) => l.id);
  if (leadIds.length === 0) return { customerId: customer.id, leadIds, fileIds: [] };
  const { rows: files } = await client.query<{ id: string }>(
    `select f.id, f.code from stored_files f
      where f.shop_id = $1 and f.removed_at is null
        and (exists (select 1 from attachments a where a.shop_id = f.shop_id and a.file_id = f.id and a.lead_id = any($2::uuid[]))
          or exists (select 1 from inbound_messages m
                      where m.shop_id = f.shop_id and m.lead_id = any($2::uuid[]) and f.code = any(m.attachment_file_ids)))
      order by f.code`,
    [shop.shopId, leadIds],
  );
  return { customerId: customer.id, leadIds, fileIds: files.map((f) => f.id) };
}
