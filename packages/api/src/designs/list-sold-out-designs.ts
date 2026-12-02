/**
 * List Sold-out designs (EP-22-S9): active designs that are sold out (EP-15-S11, SOLD_OUT_SQL),
 * each with its most recent piece's tag, purity and style, the asked-for count, and the maker of
 * that piece to order another from. The most recent piece is picked as Read Reorder draft picks
 * it, so the card names the same karigar the order copy will; a maker who is no longer active is
 * left out (EP-16-S8). Most recent piece first; keyset paging on (that time desc, design id desc).
 */
import type { contract } from '@goldsmith/shared';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { SOLD_OUT_SQL } from './design-store.js';
interface SoldOutRow {
  id: string;
  code: string;
  name: string;
  version: number;
  tag_no: string;
  purity: string | null;
  style: string | null;
  maker_code: string | null;
  maker_name: string | null;
  maker_status: string | null;
  asked_count: number;
  first_asked_at: Date | null;
  page_sort: string;
}
export const listSoldOutDesigns: Handler<typeof contract.listSoldOutDesigns> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  const where = [`d.shop_id = $1`, `d.status = 'active'`, SOLD_OUT_SQL];
  if (input.cursor !== undefined) {
    const [sortText, id] = decodeCursor(input.cursor);
    params.push(sortText, id);
    where.push(`(last.sort_at, d.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<SoldOutRow>(
      `select d.id, d.code, d.name, d.version, last.tag_no, last.purity, last.style,
              k.code as maker_code, k.name as maker_name, k.status as maker_status,
              (select count(*)::int from lead_items li where li.shop_id = d.shop_id and li.design_id = d.id) as asked_count,
              (select min(l.arrived_at) from lead_items li join leads l on l.id = li.lead_id
                where li.shop_id = d.shop_id and li.design_id = d.id) as first_asked_at,
              last.sort_at::text as page_sort
         from designs d
        cross join lateral (
          select p.tag_no, p.purity, p.style, p.made_by_id,
                 coalesce(p.sold_at, p.in_stock_at, p.tagged_at, '1970-01-01Z') as sort_at
            from pieces p
           where p.shop_id = d.shop_id and p.design_id = d.id
           order by coalesce(p.sold_at, p.in_stock_at, p.tagged_at) desc nulls last, p.id desc
           limit 1
        ) last
         left join karigars k on k.shop_id = d.shop_id and k.id = last.made_by_id
        where ${where.join(' and ')}
        order by last.sort_at desc, d.id desc
        limit $${params.length}`,
      params,
    )
    .then(
      (res) => res.rows,
      (err: unknown) => {
        // A well-formed cursor whose time PostgreSQL cannot read: data exception.
        if (input.cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
          throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
        }
        throw err;
      },
    );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    ok: true,
    items: page.map((r) => ({
      designId: r.code,
      name: r.name,
      lastTagNo: r.tag_no,
      purity: r.purity,
      style: r.style,
      askedCount: r.asked_count,
      firstAskedAt: r.first_asked_at?.toISOString() ?? null,
      reorderFrom: r.maker_code !== null && r.maker_status === 'active' ? { id: r.maker_code, name: r.maker_name ?? '' } : null,
      version: r.version,
    })),
    nextCursor: rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null,
    pageSize,
  };
};
