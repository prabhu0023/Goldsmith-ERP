/**
 * List Scales (EP-14-S1): the shop's active scales in name order, for the picker; with
 * `includeRetired` the retired ones too, with their status. Staff and owner; a karigar is refused
 * by the permission check. Keyset paging by (name, id).
 */
import { type contract, unitsToGrams } from '@goldsmith/shared';
import { clampPageSize } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { decodeTextCursor, encodeTextCursor } from '../users/text-cursor.js';
import { SCALE_COLUMNS, type ScaleRow } from './scale-store.js';

export const listScales: Handler<typeof contract.listScales> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const after = input.cursor === undefined ? undefined : decodeTextCursor(input.cursor);
  const params: unknown[] = [ctx.shop.shopId];
  const statusSql = input.includeRetired === true ? '' : " and s.status = 'active'";
  let afterSql = '';
  if (after) {
    params.push(after[0], after[1]);
    afterSql = ' and (s.name, s.id) > ($2, $3::uuid)';
  }
  params.push(pageSize + 1);
  const { rows } = await tx.client.query<ScaleRow>(
    `select ${SCALE_COLUMNS}
       from scales s
      where s.shop_id = $1${statusSql}${afterSql}
      order by s.name, s.id
      limit $${params.length}`,
    params,
  );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last ? encodeTextCursor([last.name, last.id]) : null;
  const items = page.map((r) => ({
    id: r.code,
    name: r.name,
    readabilityUnits: r.readability_units,
    readabilityG: unitsToGrams(r.readability_units),
    capacityUnits: r.capacity_units,
    capacityG: unitsToGrams(r.capacity_units),
    status: r.status,
    counterKey: r.counter_key,
    version: r.version,
  }));
  return { ok: true, items, nextCursor, pageSize };
};
