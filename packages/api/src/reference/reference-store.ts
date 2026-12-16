/**
 * The shared reference checks (EP-15-S4) that the manifest, tag and order-copy operations of
 * EP-19 and EP-21 call inside their own transactions. A write carries list codes ("PUR-002"); a
 * new value must name an active entry, while a retired entry the record already holds stays
 * valid (an open parcel never breaks when the owner retires a kind). The entry row is locked
 * `for share`, so a retire that runs at the same moment waits for the write, or the write sees
 * the retire.
 */
import { DomainError, REFERENCE_CODE_PREFIX, REFERENCE_MESSAGES, REFERENCE_NOUN, type ReferenceList } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
/** Each list's table, code prefix and the noun its sentences use. */
export const LIST_TABLES = {
  categories: { table: 'categories', prefix: REFERENCE_CODE_PREFIX.categories, noun: REFERENCE_NOUN.categories },
  styles: { table: 'styles', prefix: REFERENCE_CODE_PREFIX.styles, noun: REFERENCE_NOUN.styles },
  purities: { table: 'purities', prefix: REFERENCE_CODE_PREFIX.purities, noun: REFERENCE_NOUN.purities },
  inclusionTypes: { table: 'inclusion_types', prefix: REFERENCE_CODE_PREFIX.inclusionTypes, noun: REFERENCE_NOUN.inclusionTypes },
  specialties: { table: 'specialties', prefix: REFERENCE_CODE_PREFIX.specialties, noun: REFERENCE_NOUN.specialties },
  setTypes: { table: 'set_types', prefix: REFERENCE_CODE_PREFIX.setTypes, noun: REFERENCE_NOUN.setTypes },
} as const satisfies Record<ReferenceList, { table: string; prefix: string; noun: string }>;
export interface ResolveOptions {
  /** The input field the code came in, named in the refusal. */
  field: string;
  /** The entry the record already holds: it stays valid even when retired. */
  existingId?: string | null;
}
/**
 * The uuid of the entry with this code. An unknown code is "Pick a <noun> from the list."; a
 * retired entry that is not the record's current one is "<name> is no longer on the <noun> list.".
 */
export async function resolveReference(
  tx: Tx,
  shop: ShopContext,
  list: ReferenceList,
  code: string,
  { field, existingId }: ResolveOptions,
): Promise<string> {
  const { table, noun } = LIST_TABLES[list];
  const { rows } = await tx.client.query<{ id: string; name: string; status: string }>(
    `select id, name, status from ${table} where shop_id = $1 and code = $2 for share`,
    [shop.shopId, code],
  );
  const row = rows[0];
  if (!row) throw new ValidationError(field, REFERENCE_MESSAGES.unknown(noun));
  if (row.status !== 'active' && row.id !== existingId) throw new ValidationError(field, REFERENCE_MESSAGES.retired(row.name, noun));
  return row.id;
}
export interface ReferenceCodes {
  categoryId?: string;
  styleId?: string;
  purityId?: string;
  inclusionTypeId?: string;
}
/** The entry uuids the record holds today, keyed like the input. */
export type ExistingReferences = { [K in keyof ReferenceCodes]?: string | null };
const FIELD_LIST: Record<keyof ReferenceCodes, ReferenceList> = {
  categoryId: 'categories',
  styleId: 'styles',
  purityId: 'purities',
  inclusionTypeId: 'inclusionTypes',
};
/**
 * Resolve every code given to its entry uuid, keyed like the input (S4 AC1 to AC3). `existing`
 * holds the record's current entries, so an unchanged retired entry is accepted.
 */
export async function assertActiveReferences(
  tx: Tx,
  shop: ShopContext,
  codes: ReferenceCodes,
  existing: ExistingReferences = {},
): Promise<ExistingReferences> {
  const out: ExistingReferences = {};
  for (const field of Object.keys(FIELD_LIST) as Array<keyof ReferenceCodes>) {
    const code = codes[field];
    if (code === undefined) continue;
    out[field] = await resolveReference(tx, shop, FIELD_LIST[field], code, { field, existingId: existing[field] });
  }
  return out;
}
/**
 * A lead item may hold a free-text style while it is a lead; routing it to make needs a style
 * entry (S4 AC4). Lead-item routing (EP-28) calls this with the item's `style_id`.
 */
export function assertStyleForMake(styleId: string | null | undefined): void {
  if (!styleId) throw new DomainError(REFERENCE_MESSAGES.styleForMake);
}
