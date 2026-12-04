/**
 * Showcase reads and writes shared by the EP-34 showcase handlers: the showcase row by its code
 * (SC-<year>-NNNN), its pieces in order with their state now, and the pieces replaced as a whole.
 * A showcase is a draft until sent_at is set; it is then sent to one customer (customer_id) or to
 * an audience group (audience_group). The public link token is never read or stored here.
 */
import type { ShowcaseStatus } from '@goldsmith/shared';
import type pg from 'pg';
import { nextCode } from '../db/codes.js';
import type { ShopContext } from '../db/shop-context.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import { type AttachedPiece, type TemplateRow, templateById } from './broadcast-store.js';
type Queryable = pg.Pool | pg.PoolClient;
/** The sentence for a save or send that carries an older version of a showcase. */
export const SHOWCASE_CONFLICT = 'Someone else changed this showcase. Reload and try again.';
export interface ShowcaseRow {
  id: string;
  code: string;
  audience_group: string | null;
  customer_id: string | null;
  sent_at: Date | null;
  version: number;
  created_by_user_id: string | null;
  /** 0 until a public link is made; each new link adds one. */
  link_seq: number;
  link_expires_at: Date | null;
  revoked_at: Date | null;
}
export const showcaseStatusOf = (row: Pick<ShowcaseRow, 'sent_at'>): ShowcaseStatus => (row.sent_at === null ? 'draft' : 'sent');
/** A showcase by its code, or NotFoundError; `lock` takes the row for the rest of the transaction. */
export async function readShowcaseRow(client: Queryable, shop: ShopContext, code: string, lock = false): Promise<ShowcaseRow> {
  const { rows } = await client.query<ShowcaseRow>(
    `select id, code, audience_group, customer_id, sent_at, version, created_by_user_id,
            link_seq, link_expires_at, revoked_at from showcases
      where shop_id = $1 and code = $2${lock ? ' for update' : ''}`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Showcase', code);
  return rows[0];
}
/** The next showcase code, SC-<year>-NNNN. */
export const nextShowcaseCode = (client: Queryable, shop: ShopContext, at: Date): Promise<string> =>
  nextCode(client, shop, { table: 'showcases', prefix: `SC-${at.getUTCFullYear()}`, pad: 4 });
export interface ShowcasePiece extends AttachedPiece {
  style: string | null;
  collection: string | null;
}
/** The pieces of a showcase, in order, with the state each has now. */
export async function showcasePieces(client: Queryable, shop: ShopContext, showcaseId: string): Promise<ShowcasePiece[]> {
  const { rows } = await client.query<Omit<ShowcasePiece, 'pure_units'> & { pure_units: string }>(
    `select p.tag_no, p.name, p.purity, p.style, p.collection, p.status, (p.gross_units - p.stone_units)::text as pure_units,
            (select f.code from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
              where a.shop_id = p.shop_id and a.piece_id = p.id and a.owner_type = 'piece' and a.role = 'photo'
                and f.removed_at is null
              order by a.position limit 1) as photo_file_id
       from showcase_pieces sp
       join pieces p on p.shop_id = sp.shop_id and p.id = sp.piece_id
      where sp.shop_id = $1 and sp.showcase_id = $2
      order by sp.position`,
    [shop.shopId, showcaseId],
  );
  return rows.map((r) => ({ ...r, pure_units: Number(r.pure_units) }));
}
/** Replace the pieces of a showcase by the given piece ids, in order. */
export async function replaceShowcasePieces(client: Queryable, shop: ShopContext, showcaseId: string, pieceIds: readonly string[]): Promise<void> {
  await client.query('delete from showcase_pieces where shop_id = $1 and showcase_id = $2', [shop.shopId, showcaseId]);
  for (const [position, pieceId] of pieceIds.entries()) {
    await client.query('insert into showcase_pieces (shop_id, showcase_id, piece_id, position) values ($1, $2, $3, $4)', [
      shop.shopId,
      showcaseId,
      pieceId,
      position,
    ]);
  }
}
/** The shop's catalogue template (code `showcase`): its text and the Meta template with the link line. */
export async function showcaseTemplate(client: Queryable, shop: ShopContext): Promise<TemplateRow | undefined> {
  const { rows } = await client.query<{ id: string }>(`select id from broadcast_templates where shop_id = $1 and code = 'showcase'`, [shop.shopId]);
  return rows[0] ? templateById(client, shop, rows[0].id) : undefined;
}
