/**
 * Read Stock totals (EP-22-S10): the count of `in_stock` pieces and the sum of their pure gold
 * (gross minus stones), summed in the database over integer units and turned into grams only here.
 */
import { type contract, unitsToGrams } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
export const readStockTotals: Handler<typeof contract.readStockTotals> = async (tx, ctx) => {
  const { rows } = await tx.client.query<{ n: number; pure_units: string }>(
    `select count(*)::int as n, coalesce(sum(gross_units - stone_units), 0)::text as pure_units
       from pieces where shop_id = $1 and status = 'in_stock'`,
    [ctx.shop.shopId],
  );
  return { ok: true, inStockCount: rows[0].n, pureGoldG: unitsToGrams(Number(rows[0].pure_units)) };
};
