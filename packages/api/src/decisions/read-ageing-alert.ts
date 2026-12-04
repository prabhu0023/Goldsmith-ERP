/**
 * Read Ageing alert (EP-32-S11): the gold sitting too long. `in_stock` pieces that entered stock
 * strictly more than `ageingThresholdDays` Asia/Kolkata calendar days ago (exactly the threshold
 * does not count); no threshold, or nothing older, answers `alert: null`. Pure gold is an integer
 * sum; "mostly <style>" is the style held by the most aged pieces (ties: style name order, no
 * style ignored). The alert's two buttons carry their routes and the piece tags as `pieceIds`; the
 * alert is not in the queue counts or the rail badge.
 */
import {
  AGEING_MELT_LABEL,
  AGEING_MELT_ROUTE,
  AGEING_PUSH_LABEL,
  AGEING_PUSH_ROUTE,
  addShopDays,
  ageingDetail,
  ageingTitle,
  type contract,
  shopDate,
  shopDateTime,
  shopDaysBetween,
  unitsToGrams,
} from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import type { Handler } from '../pipeline/registry.js';
import { readShopSettings } from '../settings/settings-store.js';

type Queryable = pg.Pool | pg.PoolClient;
export interface AgedRow {
  id: string;
  tag_no: string;
  style: string | null;
  in_stock_at: Date;
  pure_units: string;
}

/**
 * The in_stock pieces that entered stock strictly more than `thresholdDays` Asia/Kolkata calendar
 * days before `now`, oldest first (then by tag). Read Ageing alert and Create Broadcast from
 * ageing alert (EP-34-S15) both take their pieces from here.
 */
export async function listAgedInStockPieces(client: Queryable, shop: ShopContext, now: Date, thresholdDays: number): Promise<AgedRow[]> {
  // More than N calendar days ago = before midnight (Kolkata) N days back.
  const before = new Date(shopDateTime(addShopDays(shopDate(now.getTime()), -thresholdDays), 0, 0));
  const { rows } = await client.query<AgedRow>(
    `select id, tag_no, style, in_stock_at, (gross_units - stone_units)::text as pure_units
       from pieces
      where shop_id = $1 and status = 'in_stock' and in_stock_at is not null and in_stock_at < $2
      order by in_stock_at, tag_no`,
    [shop.shopId, before],
  );
  return rows;
}
export const readAgeingAlert: Handler<typeof contract.readAgeingAlert> = async (tx, ctx) => {
  const { settings } = await readShopSettings(tx.client, ctx.shop);
  const thresholdDays = settings.ageingThresholdDays;
  if (thresholdDays === null) return { ok: true, alert: null };
  const now = ctx.at.getTime();
  const rows = await listAgedInStockPieces(tx.client, ctx.shop, ctx.at, thresholdDays);
  if (rows.length === 0) return { ok: true, alert: null };
  const perStyle = new Map<string, number>();
  for (const r of rows) if (r.style) perStyle.set(r.style, (perStyle.get(r.style) ?? 0) + 1);
  const mostlyStyle = [...perStyle.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0]?.[0] ?? null;
  const oldestDays = shopDaysBetween(now, rows[0].in_stock_at.getTime());
  const pureGoldG = unitsToGrams(rows.reduce((sum, r) => sum + Number(r.pure_units), 0));
  const pieceIds = rows.map((r) => r.tag_no);
  const pushParams = { pieceIds: pieceIds.join(',') };
  // "Melt and remake" opens the EP-27-S9 pick list, which lists every aged piece oldest first.
  const meltParams = { pick: 'aged' };
  return {
    ok: true,
    alert: {
      thresholdDays,
      pieceCount: rows.length,
      pureGoldG,
      mostlyStyle,
      oldestDays,
      pieceIds,
      title: ageingTitle(pureGoldG, thresholdDays),
      detail: ageingDetail(rows.length, mostlyStyle, oldestDays),
      actions: [
        { kind: 'push', label: AGEING_PUSH_LABEL, route: AGEING_PUSH_ROUTE, params: pushParams },
        { kind: 'melt', label: AGEING_MELT_LABEL, route: AGEING_MELT_ROUTE, params: meltParams },
      ],
    },
  };
};
