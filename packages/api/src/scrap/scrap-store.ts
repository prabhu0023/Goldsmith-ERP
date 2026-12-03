/**
 * Scrap request rows (EP-27): the one select every read maps to the contract item, and the
 * keyset page over pending requests. Weights come from integer units, days in stock in
 * Asia/Kolkata days; no read has an amount.
 */
import { type contract, shopDaysBetween, unitsToGrams } from '@goldsmith/shared';
import type { z } from 'zod';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import { ValidationError } from '../pipeline/api-errors.js';

type Queryable = pg.Pool | pg.PoolClient;
export type ScrapRequestItem = z.infer<typeof contract.readScrapRequest.result>['request'];

interface ItemRow {
  id: string;
  code: string;
  status: 'pending' | 'scrapped' | 'declined';
  reason: string | null;
  requested_at: Date | null;
  requested_by_id: string | null;
  requested_by_name: string | null;
  decided_at: Date | null;
  decided_by_id: string | null;
  decided_by_name: string | null;
  pool_entry_code: string | null;
  tag_no: string;
  piece_name: string;
  purity: string | null;
  gross_units: string;
  stone_units: string;
  in_stock_at: Date | null;
  page_sort: string | null;
}

/** `$1` is the shop. The names come from the row, else from the user. */
const ITEM_SELECT = `
  select sr.id, sr.code, sr.status, sr.reason, sr.requested_at, sr.requested_by_id,
         coalesce(sr.requested_by_name, ru.name) as requested_by_name,
         sr.decided_at, sr.decided_by_id, coalesce(sr.decided_by_name, du.name) as decided_by_name, sr.pool_entry_code,
         p.tag_no, p.name as piece_name, p.purity, p.gross_units::text as gross_units, p.stone_units::text as stone_units,
         p.in_stock_at, sr.requested_at::text as page_sort
    from scrap_requests sr
    join pieces p on p.shop_id = sr.shop_id and p.id = sr.piece_id
    left join users ru on ru.shop_id = sr.shop_id and ru.id = sr.requested_by_id
    left join users du on du.shop_id = sr.shop_id and du.id = sr.decided_by_id`;

/** The contract item and the requester's user id the read handler checks against. */
export function toScrapItem(row: ItemRow, now: Date): ScrapRequestItem & { requestedById: string | null } {
  const gross = Number(row.gross_units);
  const stone = Number(row.stone_units);
  return {
    requestId: row.code,
    status: row.status,
    tagNo: row.tag_no,
    pieceName: row.piece_name,
    purity: row.purity,
    daysInStock: row.in_stock_at ? shopDaysBetween(now.getTime(), row.in_stock_at.getTime()) : null,
    grossG: unitsToGrams(gross),
    stoneG: unitsToGrams(stone),
    pureGoldG: unitsToGrams(gross - stone),
    requestedBy: row.requested_by_name === null ? null : { id: row.requested_by_id, name: row.requested_by_name },
    requestedAt: row.requested_at?.toISOString() ?? null,
    reason: row.reason ?? '',
    decidedBy: row.decided_by_name === null ? null : { id: row.decided_by_id, name: row.decided_by_name },
    decidedAt: row.decided_at?.toISOString() ?? null,
    poolEntryCode: row.pool_entry_code,
    requestedById: row.requested_by_id,
  };
}

const withoutRequesterId = ({ requestedById: _id, ...item }: ReturnType<typeof toScrapItem>): ScrapRequestItem => item;

/** The request with this code as an item, with its requester's user id; null when the shop has none. */
export async function readScrapItem(client: Queryable, shop: ShopContext, code: string, now: Date) {
  const { rows } = await client.query<ItemRow>(`${ITEM_SELECT} where sr.shop_id = $1 and sr.code = $2`, [shop.shopId, code]);
  return rows[0] ? toScrapItem(rows[0], now) : null;
}

export { withoutRequesterId };

/** One keyset page of pending requests, oldest first on (requested_at, id), with the shared cursor. */
export async function pageOfPendingScrap(client: Queryable, shop: ShopContext, now: Date, cursor: string | undefined, pageSize: number) {
  const params: unknown[] = [shop.shopId];
  let after = '';
  if (cursor !== undefined) {
    const [sortText, id] = decodeCursor(cursor);
    params.push(sortText, id);
    after = ` and (sr.requested_at, sr.id) > ($2::timestamptz, $3::uuid)`;
  }
  params.push(pageSize + 1);
  const rows = await client
    .query<ItemRow>(
      `${ITEM_SELECT}
        where sr.shop_id = $1 and sr.status = 'pending' and sr.requested_at is not null${after}
        order by sr.requested_at asc, sr.id asc
        limit $${params.length}`,
      params,
    )
    .then(
      (res) => res.rows,
      (err: unknown) => {
        // A well-formed cursor whose time PostgreSQL cannot read: data exception.
        if (cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
          throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
        }
        throw err;
      },
    );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last?.page_sort ? encodeCursor([last.page_sort, last.id]) : null;
  return { items: page.map((row) => withoutRequesterId(toScrapItem(row, now))), nextCursor };
}

export interface LockedScrapRequest {
  id: string;
  code: string;
  status: 'pending' | 'scrapped' | 'declined';
  reason: string;
  requested_by_name: string | null;
  tag_no: string;
}
/** The request with this code, locked for update with its piece's tag; not found when the shop has none. */
export async function lockScrapRequest(tx: Tx, shop: ShopContext, code: string): Promise<LockedScrapRequest> {
  const { rows } = await tx.client.query<LockedScrapRequest>(
    `select sr.id, sr.code, sr.status, coalesce(sr.reason, '') as reason, sr.requested_by_name, p.tag_no
       from scrap_requests sr join pieces p on p.shop_id = sr.shop_id and p.id = sr.piece_id
      where sr.shop_id = $1 and sr.code = $2
        for update of sr`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Scrap request', code);
  return rows[0];
}
