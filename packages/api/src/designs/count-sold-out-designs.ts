/** Count Sold-out designs (EP-15-S11 AC3): active designs with no piece in stock that have had one. */
import type { contract } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { SOLD_OUT_SQL } from './design-store.js';
export const countSoldOutDesigns: Handler<typeof contract.countSoldOutDesigns> = async (tx, ctx) => {
  const { rows } = await tx.client.query<{ n: number }>(
    `select count(*)::int as n from designs d where d.shop_id = $1 and d.status = 'active' and ${SOLD_OUT_SQL}`,
    [ctx.shop.shopId],
  );
  return { ok: true, count: rows[0].n };
};
