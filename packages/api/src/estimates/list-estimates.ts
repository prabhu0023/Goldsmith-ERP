/**
 * List Estimates: the shop's estimates newest first (the keyset is the made-at time and the id),
 * optionally narrowed to one status or one customer. Each row carries the maker, the customer, the
 * piece count and the fine gold total. Staff and owner; a karigar is refused by the permission check.
 */
import type { contract } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { ESTIMATE_SELECT, type EstimateRow, toEstimateItem } from './estimate-store.js';

export const listEstimates: Handler<typeof contract.listEstimates> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  const where = ['e.shop_id = $1'];
  if (input.status !== undefined) {
    params.push(input.status);
    where.push(`e.status = $${params.length}`);
  }
  if (input.customerId !== undefined) {
    params.push(input.customerId);
    where.push(`c.code = $${params.length}`);
  }
  if (input.cursor !== undefined) {
    const [sortText, id] = decodeCursor(input.cursor);
    params.push(sortText, id);
    where.push(`(e.created_at, e.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<EstimateRow>(`${ESTIMATE_SELECT} where ${where.join(' and ')} order by e.created_at desc, e.id desc limit $${params.length}`, params)
    .then(
      (res) => res.rows,
      (err: unknown) => {
        if (input.cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
          throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
        }
        throw err;
      },
    );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    ok: true,
    items: page.map(toEstimateItem),
    nextCursor: rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null,
    pageSize,
  };
};
