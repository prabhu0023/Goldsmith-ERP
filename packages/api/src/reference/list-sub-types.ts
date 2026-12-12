/**
 * List Sub-types (EP-15): the sub-types of one category, or of every category, for a picker or the
 * owner's screen. Active ones come in category order and then the owner's order within the
 * category; `includeRetired` adds the retired ones with their status. An entry's `id` is its code
 * and `categoryId` the category's code. Owner and staff read them; a karigar does not.
 */
import type { contract } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
export const listSubTypes: Handler<typeof contract.listSubTypes> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<{
    code: string;
    category_code: string;
    name: string;
    status: 'active' | 'retired';
    sort_order: number;
    version: number;
  }>(
    `select s.code, c.code as category_code, s.name, s.status, s.sort_order, s.version
       from category_sub_types s
       join categories c on c.shop_id = s.shop_id and c.id = s.category_id
      where s.shop_id = $1
        and ($2::text is null or c.code = $2)
        and ($3::boolean or s.status = 'active')
      order by c.sort_order, c.code, s.sort_order, s.code`,
    [ctx.shop.shopId, input.categoryId ?? null, input.includeRetired === true],
  );
  return {
    ok: true,
    entries: rows.map((r) => ({
      id: r.code,
      categoryId: r.category_code,
      name: r.name,
      status: r.status,
      sortOrder: r.sort_order,
      version: r.version,
    })),
  };
};
