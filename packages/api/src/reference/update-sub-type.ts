/**
 * Update Sub-type (EP-15): the owner renames, retires, reactivates or moves one sub-type, with the
 * version they read. A key left out keeps its value. The write takes the category's advisory lock,
 * so two owners reordering at once wait for each other and the category always holds the places
 * 1 to N once each; a position counts within the category. A rename keeps the code, so every piece
 * that holds it shows the new words on its next read; a retired sub-type stays on existing pieces
 * and is no longer offered. Saving what is stored changes nothing and writes no entry. Otherwise
 * one entry per kind of change, in the same transaction: `reference_entry_renamed`,
 * `reference_entry_retired` or `reference_entry_reactivated`, and `reference_entry_reordered`.
 */
import { type contract, REFERENCE_ADMIN_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import { StaleWriteError } from '../db/versioned.js';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { assertSubTypeNameFree, cleanSubTypeName, lockSubTypes } from './sub-type-store.js';
interface SubTypeRow {
  id: string;
  code: string;
  name: string;
  status: 'active' | 'retired';
  version: number;
}
export const updateSubType: Handler<typeof contract.updateSubType> = async (tx, ctx, input) => {
  const { rows: found } = await tx.client.query<{ category_id: string; category_code: string; category_name: string }>(
    `select s.category_id, c.code as category_code, c.name as category_name
       from category_sub_types s join categories c on c.shop_id = s.shop_id and c.id = s.category_id
      where s.shop_id = $1 and s.code = $2`,
    [ctx.shop.shopId, input.subTypeId],
  );
  if (!found[0]) throw new NotFoundError('Sub-type', input.subTypeId);
  const { category_id: categoryUuid, category_code: category, category_name: categoryName } = found[0];
  await lockSubTypes(tx, ctx.shop, categoryUuid);
  const { rows: all } = await tx.client.query<SubTypeRow>(
    `select id, code, name, status, version from category_sub_types
      where shop_id = $1 and category_id = $2 order by sort_order, code for update`,
    [ctx.shop.shopId, categoryUuid],
  );
  const index = all.findIndex((e) => e.code === input.subTypeId);
  if (index < 0) throw new NotFoundError('Sub-type', input.subTypeId);
  const entry = all[index];
  if (entry.version !== input.version) throw new StaleWriteError('SubType', entry.code, input.version);
  const name = input.name === undefined ? entry.name : cleanSubTypeName(input.name);
  const status = input.status ?? entry.status;
  let target = index;
  if (input.position !== undefined) {
    if (input.position < 1 || input.position > all.length) throw new ValidationError('position', REFERENCE_ADMIN_MESSAGES.position(all.length));
    target = input.position - 1;
  }
  const renamed = name !== entry.name;
  const statusChanged = status !== entry.status;
  const moved = target !== index;
  if (!renamed && !statusChanged && !moved) {
    auditNoChange(tx.client);
    return { ok: true };
  }
  if (renamed) await assertSubTypeNameFree(tx, ctx.shop, categoryUuid, categoryName, name, entry.id);
  // The new order of the category's sub-types; places are rewritten 1 to N, only where they differ.
  const order = all.map((e) => e.id);
  order.splice(index, 1);
  order.splice(target, 0, entry.id);
  await tx.client.query('update category_sub_types set name = $3, status = $4, sort_order = $5 where shop_id = $1 and id = $2', [
    ctx.shop.shopId,
    entry.id,
    name,
    status,
    target + 1,
  ]);
  if (moved) {
    await tx.client.query(
      `update category_sub_types t set sort_order = n.place
         from unnest($2::uuid[], $3::int[]) as n(id, place)
        where t.shop_id = $1 and t.id = n.id and t.id <> $4 and t.sort_order <> n.place`,
      [ctx.shop.shopId, order, order.map((_, i) => i + 1), entry.id],
    );
  }
  const common = { entityId: entry.code, ref: entry.code };
  if (renamed) {
    await auditChange(tx, ctx, {
      ...common,
      kind: 'reference_entry_renamed',
      summary: `Sub-type ${entry.code} of ${categoryName} renamed from ${entry.name} to ${name}`,
      before: { list: 'subTypes', category, name: entry.name },
      after: { list: 'subTypes', category, name },
    });
  }
  if (statusChanged) {
    const retired = status === 'retired';
    await auditChange(tx, ctx, {
      ...common,
      kind: retired ? 'reference_entry_retired' : 'reference_entry_reactivated',
      summary: `Sub-type ${entry.code} ${name} of ${categoryName} ${retired ? 'retired' : 'reactivated'}`,
      before: { list: 'subTypes', category, name, status: entry.status },
      after: { list: 'subTypes', category, name, status },
    });
  }
  if (moved) {
    await auditChange(tx, ctx, {
      ...common,
      kind: 'reference_entry_reordered',
      summary: `Sub-type ${entry.code} ${name} of ${categoryName} moved from place ${index + 1} to place ${target + 1}`,
      before: { list: 'subTypes', category, name, position: index + 1 },
      after: { list: 'subTypes', category, name, position: target + 1 },
    });
  }
  return { ok: true };
};
