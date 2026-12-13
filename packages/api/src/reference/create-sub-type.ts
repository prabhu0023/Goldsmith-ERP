/**
 * Create Sub-type (EP-15): the owner adds a sub-type to a category. It is active and last in that
 * category, and its code comes from the shop's SUB counter (SUB-007). The name is trimmed,
 * required and unique within the category ignoring case, retired sub-types included (the same
 * name may be used in another category). One `reference_entry_added` entry in the same transaction.
 */
import { type contract, REFERENCE_MESSAGES, SUB_TYPE_CODE_PREFIX } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { assertSubTypeNameFree, cleanSubTypeName, lockSubTypes } from './sub-type-store.js';
export const createSubType: Handler<typeof contract.createSubType> = async (tx, ctx, input) => {
  const name = cleanSubTypeName(input.name);
  const { rows: found } = await tx.client.query<{ id: string; name: string }>('select id, name from categories where shop_id = $1 and code = $2', [
    ctx.shop.shopId,
    input.categoryId,
  ]);
  const category = found[0];
  if (!category) throw new ValidationError('categoryId', REFERENCE_MESSAGES.unknown('category'));
  await lockSubTypes(tx, ctx.shop, category.id);
  await assertSubTypeNameFree(tx, ctx.shop, category.id, category.name, name);
  const code = await nextCode(tx.client, ctx.shop, { table: 'category_sub_types', prefix: SUB_TYPE_CODE_PREFIX });
  await tx.client.query(
    `insert into category_sub_types (shop_id, category_id, code, name, status, sort_order)
     values ($1, $2, $3, $4, 'active',
             (select coalesce(max(sort_order), 0) + 1 from category_sub_types where shop_id = $1 and category_id = $2))`,
    [ctx.shop.shopId, category.id, code, name],
  );
  await auditChange(tx, ctx, {
    kind: 'reference_entry_added',
    entityId: code,
    ref: code,
    summary: `Sub-type ${code} ${name} added to ${category.name}`,
    before: null,
    after: { list: 'subTypes', category: input.categoryId, name, status: 'active' },
  });
  return { ok: true, id: code };
};
