/**
 * List Shareable pieces (EP-34-S5): the in-stock pieces a broadcast or showcase can show, newest
 * first, with the photo, name, tag, purity and pure gold (gross minus stones from integer units,
 * four decimals). Only `in_stock` appears, so a stopped, billed or scrapped piece never does.
 * Filters: a search term (name, style, collection or the end of the tag), style, collection, tag and a
 * pure-gold range; every term is a parameter. Keyset paging on (in-stock time desc, id desc).
 * No value field.
 */
import { type contract, unitsToGrams } from '@goldsmith/shared';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';

interface Row {
  id: string;
  tag_no: string;
  name: string;
  purity: string | null;
  style: string | null;
  collection: string | null;
  pure_units: string;
  photo_file_id: string | null;
  page_sort: string;
}
const SORT = `coalesce(p.in_stock_at, '1970-01-01Z')`;
/** The term for a LIKE pattern, with its wildcards taken literally. */
const likeEscape = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);

export const listShareablePieces: Handler<typeof contract.listShareablePieces> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  const where = [`p.shop_id = $1`, `p.status = 'in_stock'`];
  const add = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  if (input.q) {
    const t = `${add(likeEscape(input.q))}::text`;
    where.push(`(upper(p.tag_no) like '%' || upper(${t}) or p.name ilike '%' || ${t} || '%' or p.style ilike '%' || ${t} || '%' or p.collection ilike '%' || ${t} || '%')`);
  }
  if (input.style) where.push(`p.style ilike '%' || ${add(likeEscape(input.style))}::text || '%'`);
  if (input.collection) where.push(`p.collection ilike '%' || ${add(likeEscape(input.collection))}::text || '%'`);
  if (input.tag) where.push(`upper(p.tag_no) like '%' || upper(${add(likeEscape(input.tag))}::text) || '%'`);
  if (input.minWeightG !== undefined) where.push(`(p.gross_units - p.stone_units) >= ${add(input.minWeightG)}::bigint`);
  if (input.maxWeightG !== undefined) where.push(`(p.gross_units - p.stone_units) <= ${add(input.maxWeightG)}::bigint`);
  if (input.cursor !== undefined) {
    const [sortText, id] = decodeCursor(input.cursor);
    const a = add(sortText);
    const b = add(id);
    where.push(`(${SORT}, p.id) < (${a}::timestamptz, ${b}::uuid)`);
  }
  const limit = add(pageSize + 1);
  const rows = await tx.client
    .query<Row>(
      `select p.id, p.tag_no, p.name, p.purity, p.style, p.collection, (p.gross_units - p.stone_units)::text as pure_units,
              (select f.code from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
                where a.shop_id = p.shop_id and a.piece_id = p.id and a.owner_type = 'piece' and a.role = 'photo'
                  and f.removed_at is null
                order by a.position limit 1) as photo_file_id,
              (${SORT})::text as page_sort
         from pieces p
        where ${where.join(' and ')}
        order by ${SORT} desc, p.id desc
        limit ${limit}`,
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
      id: r.tag_no,
      name: r.name,
      purity: r.purity,
      style: r.style,
      collection: r.collection,
      pureGoldG: unitsToGrams(Number(r.pure_units)),
      photoFileId: r.photo_file_id,
      status: 'in_stock' as const,
    })),
    nextCursor: rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null,
    pageSize,
  };
};
