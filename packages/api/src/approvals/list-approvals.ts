/**
 * List Approvals: the shop's memos, open ones by due date and code (the keyset is the due date and
 * the code), optionally narrowed to one lead or one customer. The state words use today's shop date.
 * No amounts.
 */
import { type contract, shopDate } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { decodeApprovalCursor, encodeApprovalCursor, MEMO_SELECT, type MemoRow, toApprovalItem } from './approval-store.js';
export const listApprovals: Handler<typeof contract.listApprovals> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  const where = ['a.shop_id = $1'];
  if (input.status !== 'all') {
    params.push(input.status);
    where.push(`a.status = $${params.length}`);
  }
  if (input.leadId !== undefined) {
    params.push(input.leadId);
    where.push(`l.code = $${params.length}`);
  }
  if (input.customerId !== undefined) {
    params.push(input.customerId);
    where.push(`c.code = $${params.length}`);
  }
  if (input.cursor !== undefined) {
    const [dueDate, code] = decodeApprovalCursor(input.cursor);
    params.push(dueDate, code);
    where.push(`(a.due_date, a.code) > ($${params.length - 1}::date, $${params.length}::text)`);
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<MemoRow>(`${MEMO_SELECT} where ${where.join(' and ')} order by a.due_date asc, a.code asc limit $${params.length}`, params)
    .then(
      (res) => res.rows,
      (err: unknown) => {
        if (input.cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
          throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
        }
        throw err;
      },
    );
  const today = shopDate(ctx.at.getTime());
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    ok: true,
    items: page.map((r) => toApprovalItem(r, today)),
    nextCursor: rows.length > pageSize && last ? encodeApprovalCursor(last) : null,
    pageSize,
  };
};
