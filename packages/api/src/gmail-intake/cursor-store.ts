/**
 * The poll cursor (Gmail lead automation, design 2.11 and 2.14; FR3): one `mailbox_cursors` row for
 * each shop, provider and mailbox. It is read with a row lock and written in the same transaction
 * as the leads, so the cursor never passes a message that was not processed. The cursor is opaque
 * here (a Gmail history id today) and is never logged.
 */
import type { ShopContext } from '../db/shop-context.js';
import type { Tx } from '../pipeline/operation-transaction.js';
export interface StoredCursor {
  cursor: string;
  syncedAt: Date;
}
/** The row of `mailbox`, locked until the transaction ends, or null when there is none yet. */
export async function readCursorForUpdate(tx: Tx, shop: ShopContext, mailbox: string): Promise<StoredCursor | null> {
  const { rows } = await tx.client.query<{ cursor: string; synced_at: Date }>(
    `select cursor, synced_at from mailbox_cursors where shop_id = $1 and provider = 'gmail' and mailbox = $2 for update`,
    [shop.shopId, mailbox],
  );
  return rows[0] ? { cursor: rows[0].cursor, syncedAt: rows[0].synced_at } : null;
}
/** Store the first cursor of `mailbox`; a row made meanwhile by another worker is kept. */
export async function insertCursor(tx: Tx, shop: ShopContext, mailbox: string, cursor: string, at: Date): Promise<void> {
  await tx.client.query(
    `insert into mailbox_cursors (shop_id, provider, mailbox, cursor, synced_at) values ($1, 'gmail', $2, $3, $4)
     on conflict (shop_id, provider, mailbox) do nothing`,
    [shop.shopId, mailbox, cursor, at],
  );
}
/** Move the cursor of `mailbox` on and record when the sync ran. */
export async function writeCursor(tx: Tx, shop: ShopContext, mailbox: string, cursor: string, at: Date): Promise<void> {
  await tx.client.query(`update mailbox_cursors set cursor = $3, synced_at = $4 where shop_id = $1 and provider = 'gmail' and mailbox = $2`, [
    shop.shopId,
    mailbox,
    cursor,
    at,
  ]);
}
