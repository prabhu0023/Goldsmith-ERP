/**
 * List Opted-in customers (EP-34-S13): the active customers who are opted in to WhatsApp, by name,
 * for the "To one person" picker. The search is a case-insensitive "contains" on the name only. The
 * answer holds the code, name and group: no phone, city or history. Keyset paged by (name, id).
 * Consent is the `customers.opted_in` copy; the send still checks the ledger (consentAtSend).
 */
import type { contract } from '@goldsmith/shared';
import { clampPageSize } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { decodeTextCursor, encodeTextCursor } from '../users/text-cursor.js';
interface Row {
  id: string;
  code: string;
  name: string;
  customer_group: string;
}
export const listOptedInCustomers: Handler<typeof contract.listOptedInCustomers> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const after = input.cursor === undefined ? undefined : decodeTextCursor(input.cursor);
  const params: unknown[] = [ctx.shop.shopId];
  const where = ['c.shop_id = $1', "c.status = 'active'", 'c.opted_in'];
  if (input.q) {
    params.push(`%${input.q.replace(/[\\%_]/g, '\\$&')}%`);
    where.push(`c.name ilike $${params.length}`);
  }
  if (after) {
    params.push(after[0], after[1]);
    where.push(`(c.name, c.id) > ($${params.length - 1}, $${params.length}::uuid)`);
  }
  params.push(pageSize + 1);
  const { rows } = await tx.client.query<Row>(
    `select c.id, c.code, c.name, c.customer_group from customers c
      where ${where.join(' and ')}
      order by c.name, c.id
      limit $${params.length}`,
    params,
  );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    ok: true,
    items: page.map((r) => ({ id: r.code, name: r.name, group: r.customer_group })),
    nextCursor: rows.length > pageSize && last ? encodeTextCursor([last.name, last.id]) : null,
    pageSize,
  };
};
