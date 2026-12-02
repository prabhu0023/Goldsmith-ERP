/**
 * List Deletion requests (EP-39-S8): the shop's requests, newest received first, keyset paged on
 * (received_at, id). Filtered by status and by customer code when given; an unknown customer code
 * gives an empty list. The customer name shown is the record's current one, so an erased
 * customer reads "Erased customer". Read only: no audit entry.
 */
import { type contract, type DeletionRequestStatus, type DeletionScope, formatShopTime } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
interface RequestRow {
  id: string;
  code: string;
  customer_code: string;
  customer_name: string;
  status: DeletionRequestStatus;
  received_via: 'counter';
  received_at: Date;
  received_at_text: string;
  recorded_by_name: string | null;
  decided_by_name: string | null;
  decided_at: Date | null;
  reason: string | null;
  completed_at: Date | null;
  scope: DeletionScope | null;
  version: number;
}
export const listDeletionRequests: Handler<typeof contract.listDeletionRequests> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  const where: string[] = ['d.shop_id = $1'];
  if (input.status !== undefined) {
    params.push(input.status);
    where.push(`d.status = $${params.length}`);
  }
  if (input.customerId !== undefined) {
    params.push(input.customerId);
    where.push(`c.code = $${params.length}`);
  }
  if (input.cursor !== undefined) {
    const [atText, id] = decodeCursor(input.cursor);
    params.push(atText, id);
    where.push(`(d.received_at, d.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  params.push(pageSize + 1);
  const { rows } = await tx.client
    .query<RequestRow>(
      `select d.id, d.code, c.code as customer_code, c.name as customer_name, d.status, d.received_via,
              d.received_at, d.received_at::text as received_at_text, r.name as recorded_by_name,
              o.name as decided_by_name, d.decided_at, d.reason, d.completed_at, d.scope, d.version
         from deletion_requests d
         join customers c on c.shop_id = d.shop_id and c.id = d.customer_id
         left join users r on r.shop_id = d.shop_id and r.id = d.recorded_by
         left join users o on o.shop_id = d.shop_id and o.id = d.decided_by
        where ${where.join(' and ')}
        order by d.received_at desc, d.id desc
        limit $${params.length}`,
      params,
    )
    .catch((err: unknown) => {
      // A well-formed cursor whose time PostgreSQL cannot read (e.g. month 13): data exception.
      if (input.cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
        throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
      }
      throw err;
    });
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last ? encodeCursor([last.received_at_text, last.id]) : null;
  const items = page.map((row) => ({
    id: row.code,
    customerId: row.customer_code,
    customerName: row.customer_name,
    status: row.status,
    receivedVia: row.received_via,
    receivedAt: row.received_at.toISOString(),
    receivedAtLocal: formatShopTime(row.received_at.getTime()),
    recordedBy: row.recorded_by_name,
    decidedBy: row.decided_by_name,
    decidedAt: row.decided_at?.toISOString() ?? null,
    reason: row.reason,
    completedAt: row.completed_at?.toISOString() ?? null,
    scope: row.scope,
    version: row.version,
  }));
  return { ok: true, items, nextCursor, pageSize };
};
