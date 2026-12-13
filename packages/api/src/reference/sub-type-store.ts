/**
 * Guards shared by the owner's sub-type maintenance (EP-15). Every write to one category's
 * sub-types first takes that category's advisory lock, so two owners adding or reordering at the
 * same moment wait for each other and never leave two sub-types in one place.
 */
import { REFERENCE_ADMIN_MESSAGES, REFERENCE_NAME_MAX } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
export const SUB_TYPE_NOUN = 'sub-type';
/** Serialise the writes to one category's sub-types (by the category's uuid) until the transaction ends. */
export async function lockSubTypes(tx: Tx, shop: ShopContext, categoryUuid: string): Promise<void> {
  await tx.client.query('select pg_advisory_xact_lock(hashtext($1))', [`${shop.shopId}|reference|subTypes|${categoryUuid}`]);
}
/** The trimmed name; an empty or over-long one is refused with a sentence. */
export function cleanSubTypeName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new ValidationError('name', REFERENCE_ADMIN_MESSAGES.nameRequired(SUB_TYPE_NOUN));
  if (trimmed.length > REFERENCE_NAME_MAX) throw new ValidationError('name', REFERENCE_ADMIN_MESSAGES.nameTooLong(SUB_TYPE_NOUN));
  return trimmed;
}
/**
 * Refuse a name another sub-type of the same category holds, ignoring case and outer spaces,
 * retired ones included. The sentence names the stored spelling and the category.
 */
export async function assertSubTypeNameFree(
  tx: Tx,
  shop: ShopContext,
  categoryUuid: string,
  categoryName: string,
  name: string,
  exceptId?: string,
): Promise<void> {
  const { rows } = await tx.client.query<{ name: string }>(
    `select name from category_sub_types
      where shop_id = $1 and category_id = $2 and lower(btrim(name)) = lower($3) and ($4::uuid is null or id <> $4)
      limit 1`,
    [shop.shopId, categoryUuid, name, exceptId ?? null],
  );
  if (rows[0]) throw new ValidationError('name', REFERENCE_ADMIN_MESSAGES.subTypeDuplicate(rows[0].name, categoryName));
}
