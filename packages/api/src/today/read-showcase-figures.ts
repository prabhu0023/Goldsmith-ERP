/**
 * Read Showcase figures (EP-31-S8): pure gold on the floor and the in-stock count, the pieces held
 * back (draft, with the owner or stopped; billed and scrapped are not counted), and the pieces out
 * today. Sums are integer sums in the database, turned into grams only here. No value field.
 */
import { type contract, unitsToGrams, WITH_QC_STATES } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { piecesOutToday } from './pieces-out-today.js';
export const readShowcaseFigures: Handler<typeof contract.readShowcaseFigures> = async (tx, ctx) => {
  const { rows } = await tx.client.query<{ sellable: number; pure_units: string; held_back: number }>(
    `select count(*) filter (where status = 'in_stock')::int as sellable,
            coalesce(sum(gross_units - stone_units) filter (where status = 'in_stock'), 0)::text as pure_units,
            count(*) filter (where status = any($2::text[]))::int as held_back
       from pieces where shop_id = $1`,
    [ctx.shop.shopId, [...WITH_QC_STATES]],
  );
  const out = await piecesOutToday(tx.client, ctx.shop.shopId, ctx.at.getTime());
  return {
    ok: true,
    pureGoldOnFloorG: unitsToGrams(Number(rows[0].pure_units)),
    sellableCount: rows[0].sellable,
    heldBackCount: rows[0].held_back,
    piecesOutTodayCount: out.count,
    goldOutTodayG: unitsToGrams(out.pureUnits),
  };
};
