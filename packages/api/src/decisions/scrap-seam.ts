/**
 * The scrap half of the owner's queue (EP-32-S5). EP-27 creates the `scrap_requests` rows
 * (`requestScrap`, EP-27-S2), and a request is `pending` until the owner scraps or declines it.
 * This is the card's own count-and-name query inside the queue's transaction; the owner's scrap
 * list (`listPendingScrapRequests`, EP-27-S5) pages the same rows and the same order.
 */
import { EDITS_CARD_NAMED, type ScrapCardItem, shopDaysBetween } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';

export interface PendingScrap {
  total: number;
  /** The oldest few requests, as the card names them. */
  named: ScrapCardItem[];
}

interface ScrapRow {
  name: string;
  in_stock_at: Date | null;
  pure_units: string;
  requested_by_name: string | null;
  total: number;
}

/** The pending scrap requests: their count and the oldest three, with days in stock in Kolkata calendar days at `at`. */
export async function listPendingScrap(client: pg.Pool | pg.PoolClient, shop: ShopContext, at: Date): Promise<PendingScrap> {
  const { rows } = await client.query<ScrapRow>(
    `select p.name, p.in_stock_at, (p.gross_units - p.stone_units)::text as pure_units, s.requested_by_name,
            count(*) over ()::int as total
       from scrap_requests s
       join pieces p on p.shop_id = s.shop_id and p.id = s.piece_id
      where s.shop_id = $1 and s.status = 'pending'
      order by s.requested_at nulls last, s.code
      limit $2`,
    [shop.shopId, EDITS_CARD_NAMED],
  );
  return {
    total: rows[0]?.total ?? 0,
    named: rows.map((r) => ({
      pieceName: r.name,
      daysInStock: r.in_stock_at ? Math.max(0, shopDaysBetween(at.getTime(), r.in_stock_at.getTime())) : 0,
      pureUnits: Number(r.pure_units),
      requestedBy: r.requested_by_name,
    })),
  };
}
