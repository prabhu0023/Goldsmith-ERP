/**
 * Pieces out today (EP-31-S8 AC3, AC4): the pieces billed since midnight in Asia/Kolkata, with the
 * sum of their pure gold in integer units. A stock-out writes `status = 'billed'` and `sold_at`
 * through EP-22's updatePieceState, so this is the same data EP-26's summary reads; it lives in
 * this one function so EP-26 can reuse or replace it (FU-EP31-04).
 */
import { shopStartOfDay } from '@goldsmith/shared';
import type pg from 'pg';
export interface PiecesOutToday {
  count: number;
  pureUnits: number;
}
export async function piecesOutToday(client: pg.Pool | pg.PoolClient, shopId: string, now: number): Promise<PiecesOutToday> {
  const { rows } = await client.query<{ n: number; pure_units: string }>(
    `select count(*)::int as n, coalesce(sum(gross_units - stone_units), 0)::text as pure_units
       from pieces
      where shop_id = $1 and status = 'billed' and sold_at >= $2 and sold_at <= $3`,
    [shopId, new Date(shopStartOfDay(now)), new Date(now)],
  );
  return { count: rows[0].n, pureUnits: Number(rows[0].pure_units) };
}
