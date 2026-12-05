/**
 * List Aged pieces (EP-27-S9): the in-stock pieces that have sat longer than the shop's ageing
 * threshold, oldest first on (in_stock_at, tag_no), keyset paged with the shared cursor
 * ([in_stock_at text, piece id]). A piece is older than N days when it entered stock before the
 * start of today (Asia/Kolkata, no daylight time) minus N days; a piece exactly N days old is not
 * listed. An empty threshold answers an empty page, not an error. Owner only, by the central check.
 */
import { type contract, shopDaysBetween, shopStartOfDay, unitsToGrams } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import { decodeCursor, clampPageSize, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { readShopSettings } from '../settings/settings-store.js';
const DAY_MS = 24 * 60 * 60 * 1000;
interface AgedRow {
  id: string;
  tag_no: string;
  name: string;
  purity: string | null;
  gross_units: string;
  stone_units: string;
  in_stock_at: Date;
  page_sort: string;
}
export const listAgedPieces: Handler<typeof contract.listAgedPieces> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const days = (await readShopSettings(tx.client, ctx.shop)).settings.ageingThresholdDays;
  if (days === null) return { ok: true, items: [], nextCursor: null, pageSize };
  const params: unknown[] = [ctx.shop.shopId, new Date(shopStartOfDay(ctx.at.getTime()) - days * DAY_MS)];
  let after = '';
  if (input.cursor !== undefined) {
    const [sortText, id] = decodeCursor(input.cursor);
    params.push(sortText, id);
    after = ` and (p.in_stock_at, p.tag_no) > ($3::timestamptz, (select tag_no from pieces where shop_id = $1 and id = $4::uuid))`;
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<AgedRow>(
      `select p.id, p.tag_no, p.name, p.purity, p.gross_units::text as gross_units, p.stone_units::text as stone_units,
              p.in_stock_at, p.in_stock_at::text as page_sort
         from pieces p
        where p.shop_id = $1 and p.status = 'in_stock' and p.in_stock_at < $2${after}
        order by p.in_stock_at asc, p.tag_no asc
        limit $${params.length}`,
      params,
    )
    .then(
      (res) => res.rows,
      (err: unknown) => {
        if (input.cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
          throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
        }
        throw err;
      },
    );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null;
  const items = page.map((row) => ({
    tagNo: row.tag_no,
    name: row.name,
    purity: row.purity,
    daysInStock: shopDaysBetween(ctx.at.getTime(), row.in_stock_at.getTime()),
    pureGoldG: unitsToGrams(Number(row.gross_units) - Number(row.stone_units)),
  }));
  return { ok: true, items, nextCursor, pageSize };
};
