/**
 * Create Reference entry (EP-15-S3, S12): the owner adds an entry to one of the five lists. It is
 * active and last in the list, and its code comes from the shop's counter for the list (CAT-007).
 * The name is trimmed, required and unique in the list ignoring case, retired entries included. A
 * purity needs a fineness of 1 to 999 parts per thousand (its name is its label, "22K"); an
 * inclusion type needs a unit, grams or carats; no other list takes either. One
 * `reference_entry_added` entry in the same transaction.
 */
import { type contract, REFERENCE_ADMIN_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { assertNameFree, cleanEntryName, lockList } from './list-admin-store.js';
import { LIST_TABLES } from './reference-store.js';
export const createReferenceEntry: Handler<typeof contract.createReferenceEntry> = async (tx, ctx, input) => {
  const { list } = input;
  const { table, prefix, noun } = LIST_TABLES[list];
  const name = cleanEntryName(input.name, list);
  const { fineness, unit } = input;
  if (list === 'purities') {
    if (fineness === undefined || !Number.isInteger(fineness) || fineness < 1 || fineness > 999) {
      throw new ValidationError('fineness', REFERENCE_ADMIN_MESSAGES.finenessRequired);
    }
  } else if (fineness !== undefined) {
    throw new ValidationError('fineness', REFERENCE_ADMIN_MESSAGES.notForList('fineness', noun));
  }
  if (list === 'inclusionTypes') {
    if (unit === undefined) throw new ValidationError('unit', REFERENCE_ADMIN_MESSAGES.unitRequired);
  } else if (unit !== undefined) {
    throw new ValidationError('unit', REFERENCE_ADMIN_MESSAGES.notForList('unit', noun));
  }
  await lockList(tx, ctx.shop, list);
  await assertNameFree(tx, ctx.shop, list, name);
  const code = await nextCode(tx.client, ctx.shop, { table, prefix });
  const columns = ['shop_id', 'code', 'name', 'status'];
  const params: unknown[] = [ctx.shop.shopId, code, name, 'active'];
  if (list === 'purities') {
    columns.push('label', 'fineness');
    params.push(name, fineness);
  }
  if (list === 'inclusionTypes') {
    columns.push('unit');
    params.push(unit);
  }
  await tx.client.query(
    `insert into ${table} (${columns.join(', ')}, sort_order)
     values (${params.map((_, i) => `$${i + 1}`).join(', ')}, (select coalesce(max(sort_order), 0) + 1 from ${table} where shop_id = $1))`,
    params,
  );
  await auditChange(tx, ctx, {
    kind: 'reference_entry_added',
    entityId: code,
    ref: code,
    summary: `${noun[0].toUpperCase()}${noun.slice(1)} ${code} ${name} added`,
    before: null,
    after: {
      list,
      name,
      status: 'active',
      ...(list === 'purities' ? { fineness } : {}),
      ...(list === 'inclusionTypes' ? { unit } : {}),
    },
  });
  return { ok: true, id: code };
};
