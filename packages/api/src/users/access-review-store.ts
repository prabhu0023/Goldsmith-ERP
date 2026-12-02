/**
 * The access_reviews rows (EP-39-S12): the code of a new review and the open (next) review.
 */
import type pg from 'pg';
import { nextCode } from '../db/codes.js';
import type { ShopContext } from '../db/shop-context.js';

type Queryable = pg.Pool | pg.PoolClient;

export const DAY_MS = 24 * 60 * 60 * 1000;

/** The next review code, AR-001 onwards. */
export const nextReviewCode = (client: Queryable, shop: ShopContext): Promise<string> =>
  nextCode(client, shop, { table: 'access_reviews', prefix: 'AR', pad: 3 });

/** Open the next review, due at `dueAt`; its code, or null when one is open already. */
export async function insertOpenReview(client: Queryable, shop: ShopContext, dueAt: Date): Promise<string | null> {
  const code = await nextReviewCode(client, shop);
  const { rows } = await client.query<{ code: string }>(
    `insert into access_reviews (shop_id, code, due_at) values ($1, $2, $3)
     on conflict (shop_id) where done_at is null do nothing
     returning code`,
    [shop.shopId, code, dueAt],
  );
  return rows[0]?.code ?? null;
}
