/**
 * Read Went through today (EP-32-S7): what went through without the owner, for the block with no
 * buttons. Parcels released today (Asia/Kolkata day) with no loss accepted, their non-scrapped
 * pieces and pure gold as integer sums; pieces out and their gold from readStockOutToday and the
 * wishes sent from listSentWishes, called in the same transaction so they match their own reads.
 */
import { addShopDays, type contract, shopDate, shopDateTime, shopStartOfDay, unitsToGrams } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { listSentWishes } from '../wishes/list-sent-wishes.js';
import { readStockOutToday } from '../stock/stock-out-reads.js';

interface ReleasedRow {
  code: string;
  pieces: number;
  pure_units: string;
}

export const readWentThroughToday: Handler<typeof contract.readWentThroughToday> = async (tx, ctx) => {
  const now = ctx.at.getTime();
  const date = shopDate(now);
  const start = new Date(shopStartOfDay(now));
  const next = new Date(shopDateTime(addShopDays(date, 1), 0, 0));
  const { rows } = await tx.client.query<ReleasedRow>(
    `select pa.code,
            (select count(*)::int from pieces x
              where x.shop_id = pa.shop_id and x.parcel_id = pa.id and x.status <> 'scrapped') as pieces,
            coalesce((select sum(x.gross_units - x.stone_units) from pieces x
                       where x.shop_id = pa.shop_id and x.parcel_id = pa.id and x.status <> 'scrapped'), 0)::text as pure_units
       from parcels pa
      where pa.shop_id = $1 and pa.status = 'released' and pa.released_at >= $2 and pa.released_at < $3
        and pa.resolution is distinct from 'loss_accepted'
      order by pa.released_at, pa.code`,
    [ctx.shop.shopId, start, next],
  );
  const out = await readStockOutToday(tx, ctx, {});
  const wishes = await listSentWishes(tx, ctx, {});
  return {
    ok: true,
    date,
    parcels: {
      count: rows.length,
      pieceCount: rows.reduce((sum, r) => sum + r.pieces, 0),
      pureGoldG: unitsToGrams(rows.reduce((sum, r) => sum + Number(r.pure_units), 0)),
      codes: rows.map((r) => r.code),
    },
    piecesOut: out.piecesOut,
    piecesOutGoldG: out.pureGoldG,
    wishesSent: wishes.todayCount,
  };
};
