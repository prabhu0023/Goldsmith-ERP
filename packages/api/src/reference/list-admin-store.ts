/**
 * Guards shared by the owner's list maintenance (EP-15-S3). Every write to one shop's one list
 * first takes that list's advisory lock, so two owners adding or reordering at the same moment
 * wait for each other and never leave two entries in one place.
 */
import { REFERENCE_ADMIN_MESSAGES, REFERENCE_NAME_MAX, type ReferenceList } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { LIST_TABLES } from './reference-store.js';
/** Serialise the writes to one list of this shop until the transaction ends. */
export async function lockList(tx: Tx, shop: ShopContext, list: ReferenceList): Promise<void> {
  await tx.client.query('select pg_advisory_xact_lock(hashtext($1))', [`${shop.shopId}|reference|${list}`]);
}
/** The trimmed name; an empty or over-long one is refused with a sentence. */
export function cleanEntryName(name: string, list: ReferenceList): string {
  const trimmed = name.trim();
  const { noun } = LIST_TABLES[list];
  if (trimmed === '') throw new ValidationError('name', REFERENCE_ADMIN_MESSAGES.nameRequired(noun));
  if (trimmed.length > REFERENCE_NAME_MAX) throw new ValidationError('name', REFERENCE_ADMIN_MESSAGES.nameTooLong(noun));
  return trimmed;
}
/**
 * Refuse a name another entry of the list holds, ignoring case and outer spaces, retired entries
 * included. The sentence names the stored spelling ("Temple Haram is already on the category
 * list.") so the owner sees which entry to use or reactivate.
 */
export async function assertNameFree(tx: Tx, shop: ShopContext, list: ReferenceList, name: string, exceptId?: string): Promise<void> {
  const { table, noun } = LIST_TABLES[list];
  const { rows } = await tx.client.query<{ name: string }>(
    `select name from ${table} where shop_id = $1 and lower(btrim(name)) = lower($2) and ($3::uuid is null or id <> $3) limit 1`,
    [shop.shopId, name, exceptId ?? null],
  );
  if (rows[0]) throw new ValidationError('name', REFERENCE_ADMIN_MESSAGES.duplicate(rows[0].name, noun));
}
