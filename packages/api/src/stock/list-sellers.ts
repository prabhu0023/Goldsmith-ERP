/**
 * List Sellers (EP-26-S6): the active staff and owner a stock-out can name as its seller, by name
 * then id. No karigar, no deactivated or not-yet-activated user, and no phone or email. Staff and
 * owner; a karigar is refused by the permission check. Keyset paging by (name, id).
 */
import type { contract } from '@goldsmith/shared';
import { clampPageSize } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { decodeTextCursor, encodeTextCursor } from '../users/text-cursor.js';
interface SellerRow {
  id: string;
  name: string;
  role: 'staff' | 'owner';
}
export const listSellers: Handler<typeof contract.listSellers> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const after = input.cursor === undefined ? undefined : decodeTextCursor(input.cursor);
  const params: unknown[] = [ctx.shop.shopId];
  let afterSql = '';
  if (after) {
    params.push(after[0], after[1]);
    afterSql = ' and (u.name, u.id) > ($2, $3::uuid)';
  }
  params.push(pageSize + 1);
  const { rows } = await tx.client.query<SellerRow>(
    `select u.id, u.name, u.role
       from users u
      where u.shop_id = $1 and u.status = 'active' and u.role in ('staff', 'owner')${afterSql}
      order by u.name, u.id
      limit $${params.length}`,
    params,
  );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last ? encodeTextCursor([last.name, last.id]) : null;
  return { ok: true, items: page.map((r) => ({ userId: r.id, name: r.name, role: r.role })), nextCursor, pageSize };
};
