/**
 * List Setting Changes (EP-13-S3 AC4): the owner's history of accepted rule changes, read from
 * the append-only audit log (kind setting_changed), newest first on (at desc, id desc), keyset
 * paged with the shared cursor (pipeline/paging.ts). Each item has the key, its value before and
 * after, who changed it and when.
 */
import { type contract, formatShopTime, type OperationResult, SETTING_KEYS, type SettingKey } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';

interface ChangeRow {
  id: string;
  at: Date;
  entity_id: SettingKey;
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown> | null;
  actor_name: string;
  summary: string | null;
  page_sort: string;
}

type Item = OperationResult<'listSettingChanges'>['items'][number];

const toItem = (row: ChangeRow): Item => ({
  id: row.id,
  at: row.at.toISOString(),
  atLocal: formatShopTime(row.at.getTime()),
  key: row.entity_id,
  before: (row.before_value?.[row.entity_id] ?? null) as Item['before'],
  after: (row.after_value?.[row.entity_id] ?? null) as Item['after'],
  actorName: row.actor_name,
  summary: row.summary,
});

export const listSettingChanges: Handler<typeof contract.listSettingChanges> = async (tx, ctx, input) => {
  const { cursor } = input;
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId, [...SETTING_KEYS]];
  let where = `where shop_id = $1 and kind = 'setting_changed' and entity_id = any($2::text[])`;
  if (cursor !== undefined) {
    const [sortText, id] = decodeCursor(cursor);
    params.push(sortText, id);
    where += ` and (at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<ChangeRow>(
      `select id, at, entity_id, before_value, after_value, actor_name, summary, at::text as page_sort
         from audit_entries
        ${where}
        order by at desc, id desc
        limit $${params.length}`,
      params,
    )
    .then(
      (res) => res.rows,
      (err: unknown) => {
        // A well-formed cursor whose time or id PostgreSQL cannot read: data exception.
        if (cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
          throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
        }
        throw err;
      },
    );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null;
  return { ok: true, items: page.map(toItem), nextCursor, pageSize };
};
