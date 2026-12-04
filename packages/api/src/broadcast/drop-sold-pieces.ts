/**
 * Drop a sold or scrapped piece from unsent broadcasts and showcases (EP-34-S8). Called by
 * updatePieceState inside the sale's transaction, so the removal commits with the sale or not at
 * all. The piece leaves broadcast_pieces of every draft and scheduled broadcast, and
 * showcase_pieces of every showcase not yet sent (sent_at null); the remaining pieces are
 * re-numbered from 0 and the parent rows are updated so their version moves on (a screen holding
 * the old version is refused and reloads). A sent broadcast or sent showcase keeps what it sent.
 * It writes no audit entry and emits no event: the sale or scrap is audited by its own operation.
 * The send-time in_stock check (startBroadcast) stays the guard.
 */
import type { ShopContext } from '../db/shop-context.js';
import type { Tx } from '../pipeline/operation-transaction.js';

type Client = Tx['client'];

/** Re-number a parent's pieces from 0 in their current order; one update per moved row, in order. */
async function renumber(client: Client, table: 'broadcast_pieces' | 'showcase_pieces', parentColumn: string, shopId: string, parentId: string) {
  const { rows } = await client.query<{ id: string; position: number }>(
    `select id, position from ${table} where shop_id = $1 and ${parentColumn} = $2 order by position`,
    [shopId, parentId],
  );
  for (const [index, row] of rows.entries()) {
    if (row.position !== index) await client.query(`update ${table} set position = $2 where id = $1`, [row.id, index]);
  }
}

export async function dropPieceFromUnsentBroadcasts(tx: Tx, ctx: { shop: ShopContext }, pieceId: string): Promise<void> {
  const { client } = tx;
  const shopId = ctx.shop.shopId;
  const broadcasts = await client.query<{ id: string }>(
    `delete from broadcast_pieces bp
      using broadcasts b
      where bp.shop_id = $1 and bp.piece_id = $2 and b.shop_id = bp.shop_id and b.id = bp.broadcast_id
        and b.status in ('draft', 'scheduled')
      returning b.id`,
    [shopId, pieceId],
  );
  for (const { id } of broadcasts.rows) {
    await renumber(client, 'broadcast_pieces', 'broadcast_id', shopId, id);
    // The update moves the version through the bump_version trigger.
    await client.query('update broadcasts set status = status where shop_id = $1 and id = $2', [shopId, id]);
  }
  const showcases = await client.query<{ id: string }>(
    `delete from showcase_pieces sp
      using showcases s
      where sp.shop_id = $1 and sp.piece_id = $2 and s.shop_id = sp.shop_id and s.id = sp.showcase_id
        and s.sent_at is null
      returning s.id`,
    [shopId, pieceId],
  );
  for (const { id } of showcases.rows) {
    await renumber(client, 'showcase_pieces', 'showcase_id', shopId, id);
    await client.query('update showcases set sent_at = sent_at where shop_id = $1 and id = $2', [shopId, id]);
  }
}
