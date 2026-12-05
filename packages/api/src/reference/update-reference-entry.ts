/**
 * Update Reference entry (EP-15-S3, S12): the owner renames, retires, reactivates or moves one
 * entry, with the version they read. A key left out keeps its value. The write takes the list's
 * advisory lock, so two owners reordering at once wait for each other and the list always holds
 * the places 1 to N once each. A rename keeps the entry's id, so every record that points at it
 * shows the new words on its next read; a retired entry stays on existing records and is no
 * longer offered (FR-15-6, FR-15-7). Saving what is stored changes nothing and writes no entry.
 * Otherwise one entry per kind of change, in the same transaction: `reference_entry_renamed`,
 * `reference_entry_retired` or `reference_entry_reactivated`, and `reference_entry_reordered`.
 */
import { type contract, REFERENCE_ADMIN_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import { StaleWriteError } from '../db/versioned.js';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { assertNameFree, cleanEntryName, lockList } from './list-admin-store.js';
import { LIST_TABLES } from './reference-store.js';
interface EntryRow {
  id: string;
  name: string;
  status: 'active' | 'retired';
  version: number;
}
export const updateReferenceEntry: Handler<typeof contract.updateReferenceEntry> = async (tx, ctx, input) => {
  const { list } = input;
  const { table, noun } = LIST_TABLES[list];
  const title = `${noun[0].toUpperCase()}${noun.slice(1)}`;
  await lockList(tx, ctx.shop, list);
  const { rows: all } = await tx.client.query<EntryRow & { code: string }>(
    `select id, code, name, status, version from ${table} where shop_id = $1 order by sort_order, code for update`,
    [ctx.shop.shopId],
  );
  const index = all.findIndex((e) => e.code === input.entryId);
  if (index < 0) throw new NotFoundError('Reference entry', input.entryId);
  const entry = all[index];
  if (entry.version !== input.version) throw new StaleWriteError('ReferenceEntry', entry.code, input.version);
  const name = input.name === undefined ? entry.name : cleanEntryName(input.name, list);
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
  if (renamed) await assertNameFree(tx, ctx.shop, list, name, entry.id);
  // The new order of the whole list; places are rewritten 1 to N, only where they differ.
  const order = all.map((e) => e.id);
  order.splice(index, 1);
  order.splice(target, 0, entry.id);
  const label = list === 'purities' ? ', label = $3' : '';
  await tx.client.query(`update ${table} set name = $3, status = $4, sort_order = $5${label} where shop_id = $1 and id = $2`, [
    ctx.shop.shopId,
    entry.id,
    name,
    status,
    target + 1,
  ]);
  if (moved) {
    await tx.client.query(
      `update ${table} t set sort_order = n.place
         from unnest($2::uuid[], $3::int[]) as n(id, place)
        where t.shop_id = $1 and t.id = n.id and t.id <> $4 and t.sort_order <> n.place`,
      [ctx.shop.shopId, order, order.map((_, i) => i + 1), entry.id],
    );
  }
  if (renamed && list === 'specialties') {
    await tx.client.query('update karigar_specialties set specialty = $3 where shop_id = $1 and specialty_id = $2', [ctx.shop.shopId, entry.id, name]);
  }
  const common = { entityId: entry.code, ref: entry.code };
  if (renamed) {
    await auditChange(tx, ctx, {
      ...common,
      kind: 'reference_entry_renamed',
      summary: `${title} ${entry.code} renamed from ${entry.name} to ${name}`,
      before: { list, name: entry.name },
      after: { list, name },
    });
  }
  if (statusChanged) {
    const retired = status === 'retired';
    await auditChange(tx, ctx, {
      ...common,
      kind: retired ? 'reference_entry_retired' : 'reference_entry_reactivated',
      summary: `${title} ${entry.code} ${name} ${retired ? 'retired' : 'reactivated'}`,
      before: { list, name, status: entry.status },
      after: { list, name, status },
    });
  }
  if (moved) {
    await auditChange(tx, ctx, {
      ...common,
      kind: 'reference_entry_reordered',
      summary: `${title} ${entry.code} ${name} moved from place ${index + 1} to place ${target + 1}`,
      before: { list, name, position: index + 1 },
      after: { list, name, position: target + 1 },
    });
  }
  return { ok: true };
};
