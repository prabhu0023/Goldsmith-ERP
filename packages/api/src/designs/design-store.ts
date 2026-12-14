/**
 * Reads and guards shared by the design operations (EP-15-S10, S11). "Sold out" and "Asked for"
 * are counted on read from pieces and lead items; nothing is stored on the design. A design is
 * sold out when at least one of its pieces has been in stock and none is in stock now; a design
 * with no pieces is not (S11 AC5). "Asked for" counts the lead items that point at the design.
 */
import type { OperationResult } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import { StaleWriteError } from '../db/versioned.js';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
export type DesignItem = OperationResult<'readDesign'>['design'];
type Queryable = pg.Pool | pg.PoolClient;
export interface DesignRow {
  id: string;
  code: string;
  name: string;
  category_id: string;
  style_id: string;
  maker_karigar_id: string | null;
  status: 'active' | 'retired';
  version: number;
}
/** The design with this code, locked `for update`; a miss (or another shop's design) is not_found. */
export async function loadDesignForUpdate(tx: Tx, shop: ShopContext, code: string): Promise<DesignRow> {
  const { rows } = await tx.client.query<DesignRow>(
    `select id, code, name, category_id, style_id, maker_karigar_id, status, version
       from designs where shop_id = $1 and code = $2 for update`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Design', code);
  return rows[0];
}
export function assertDesignVersion(design: DesignRow, expectedVersion: number): void {
  if (design.version !== expectedVersion) throw new StaleWriteError('Design', design.code, expectedVersion);
}
/** The trimmed name; an empty one is refused with a sentence. */
export function cleanDesignName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new ValidationError('name', 'Give the design a name.');
  return trimmed;
}
/** The uuid of the karigar with this code; an unknown one is "Say which karigar it came from.". */
export async function resolveMaker(tx: Tx, shop: ShopContext, code: string, message: string): Promise<string> {
  const { rows } = await tx.client.query<{ id: string }>('select id from karigars where shop_id = $1 and code = $2', [shop.shopId, code]);
  if (!rows[0]) throw new ValidationError('makerKarigarId', message);
  return rows[0].id;
}
/** Replace the design's images with `fileIds` (stored file uuids), in that order. */
export async function replaceDesignImages(tx: Tx, shop: ShopContext, designId: string, fileIds: readonly string[]): Promise<void> {
  await tx.client.query('delete from design_images where shop_id = $1 and design_id = $2', [shop.shopId, designId]);
  for (const [position, fileId] of fileIds.entries()) {
    await tx.client.query('insert into design_images (shop_id, design_id, position, file_id) values ($1, $2, $3, $4)', [
      shop.shopId,
      designId,
      position,
      fileId,
    ]);
  }
}
/** The design's image file codes in order. */
export async function readDesignImageCodes(client: Queryable, designId: string): Promise<string[]> {
  const { rows } = await client.query<{ code: string }>(
    'select f.code from design_images i join stored_files f on f.id = i.file_id where i.design_id = $1 order by i.position',
    [designId],
  );
  return rows.map((r) => r.code);
}
/** A piece that has been in stock: it has a stock date, or it is in stock or billed now. */
const EVER_IN_STOCK = `(p.in_stock_at is not null or p.status in ('in_stock', 'billed'))`;
/** The sold-out condition on a design row aliased `d`. */
export const SOLD_OUT_SQL = `(
  exists (select 1 from pieces p where p.shop_id = d.shop_id and p.design_id = d.id and ${EVER_IN_STOCK})
  and not exists (select 1 from pieces p where p.shop_id = d.shop_id and p.design_id = d.id and p.status in ('in_stock', 'on_approval'))
)`;
/** Select list for one design with its entries, maker, images and counts (`from designs d`). */
export const DESIGN_SELECT = `
  select d.id, d.code, d.name, d.status, d.version,
         c.code as category_code, c.name as category_name, s.code as style_code, s.name as style_name,
         k.code as maker_code, k.name as maker_name,
         coalesce((select array_agg(f.code order by i.position) from design_images i
                     join stored_files f on f.id = i.file_id where i.design_id = d.id), '{}') as image_codes,
         (select count(*)::int from pieces p where p.shop_id = d.shop_id and p.design_id = d.id and p.status = 'in_stock') as in_stock,
         (select count(*)::int from pieces p where p.shop_id = d.shop_id and p.design_id = d.id and p.status = 'billed') as billed,
         (select count(*)::int from lead_items li where li.shop_id = d.shop_id and li.design_id = d.id) as asked_count,
         (select min(l.arrived_at) from lead_items li join leads l on l.id = li.lead_id
           where li.shop_id = d.shop_id and li.design_id = d.id) as first_asked_at,
         ${SOLD_OUT_SQL} as sold_out
    from designs d
    join categories c on c.id = d.category_id
    join styles s on s.id = d.style_id
    left join karigars k on k.id = d.maker_karigar_id`;
export interface DesignViewRow {
  id: string;
  code: string;
  name: string;
  status: 'active' | 'retired';
  version: number;
  category_code: string;
  category_name: string;
  style_code: string;
  style_name: string;
  maker_code: string | null;
  maker_name: string | null;
  image_codes: string[];
  in_stock: number;
  billed: number;
  asked_count: number;
  first_asked_at: Date | null;
  sold_out: boolean;
}
export function toDesignItem(r: DesignViewRow): DesignItem {
  return {
    id: r.code,
    name: r.name,
    category: { id: r.category_code, name: r.category_name },
    style: { id: r.style_code, name: r.style_name },
    maker: r.maker_code === null ? null : { id: r.maker_code, name: r.maker_name ?? '' },
    imageFileIds: r.image_codes,
    status: r.status,
    version: r.version,
    inStock: r.in_stock,
    billed: r.billed,
    askedCount: r.asked_count,
    firstAskedAt: r.first_asked_at?.toISOString() ?? null,
    soldOut: r.sold_out,
  };
}
