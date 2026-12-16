/**
 * Set reads: List Sets (newest first, keyset paging on (time, id), optionally only open or only
 * sold sets) and Read Set (one set with its pieces in the order added, each with its status now).
 * A set's `unavailableCount` is how many of its pieces are not in stock: that is what stops a
 * sale. A sold set reports 0, because its pieces are billed by that sale. No weight, price or
 * amount is read. Staff and owner; a karigar is refused by the permission check.
 */
import { type contract, unitsToGrams } from '@goldsmith/shared';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { loadMembers } from './set-store.js';

interface ItemRow {
  id: string;
  code: string;
  name: string;
  type_code: string;
  type_name: string;
  status: 'open' | 'sold';
  stock_out_code: string | null;
  created_at: Date;
  version: number;
  piece_count: number;
  gross_units: string;
  pure_units: string;
  unavailable_count: number;
  cover_file_id: string | null;
  page_sort: string;
}

/** The set's total of a weight column of its pieces, in units of 0.0001 g. */
const sumOf = (expr: string): string =>
  `(select coalesce(sum(${expr}), 0) from piece_set_pieces sp join pieces p on p.shop_id = sp.shop_id and p.id = sp.piece_id where sp.shop_id = s.shop_id and sp.set_id = s.id)`;
const PURE_SUM = sumOf('p.gross_units - p.stone_units');
/** The term for a LIKE pattern, with its wildcards taken literally. */
const likeEscape = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);
const ITEM_SELECT = `select s.id, s.code, s.name, t.code as type_code, t.name as type_name, s.status, so.code as stock_out_code,
       s.created_at, s.version, s.created_at::text as page_sort,
       (select count(*)::int from piece_set_pieces sp where sp.shop_id = s.shop_id and sp.set_id = s.id) as piece_count,
       ${sumOf('p.gross_units')}::text as gross_units,
       ${PURE_SUM}::text as pure_units,
       case when s.status = 'open'
            then (select count(*)::int from piece_set_pieces sp
                    join pieces p on p.shop_id = sp.shop_id and p.id = sp.piece_id
                   where sp.shop_id = s.shop_id and sp.set_id = s.id and p.status <> 'in_stock')
            else 0 end as unavailable_count,
       coalesce(
         (select f.code from attachments a
            join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id and f.removed_at is null
           where a.shop_id = s.shop_id and a.piece_set_id = s.id and a.role = 'photo'
           order by a.position limit 1),
         (select f.code from piece_set_pieces sp
            join attachments a on a.shop_id = sp.shop_id and a.piece_id = sp.piece_id and a.owner_type = 'piece' and a.role = 'photo'
            join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id and f.removed_at is null
           where sp.shop_id = s.shop_id and sp.set_id = s.id
           order by sp.position, a.position limit 1)) as cover_file_id
  from piece_sets s
  join set_types t on t.shop_id = s.shop_id and t.id = s.set_type_id
  left join stock_outs so on so.shop_id = s.shop_id and so.id = s.stock_out_id`;

const toItem = (r: ItemRow) => ({
  id: r.code,
  name: r.name,
  setType: { id: r.type_code, name: r.type_name },
  status: r.status,
  pieceCount: r.piece_count,
  grossG: unitsToGrams(Number(r.gross_units)),
  pureGoldG: unitsToGrams(Number(r.pure_units)),
  unavailableCount: r.unavailable_count,
  stockOutId: r.stock_out_code,
  coverFileId: r.cover_file_id,
  createdAt: r.created_at.toISOString(),
  version: r.version,
});

export const listSets: Handler<typeof contract.listSets> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  let where = 's.shop_id = $1';
  if (input.status !== undefined) {
    params.push(input.status);
    where += ` and s.status = $${params.length}`;
  }
  if (input.setTypeId !== undefined) {
    params.push(input.setTypeId);
    where += ` and t.code = $${params.length}`;
  }
  if (input.categoryId !== undefined) {
    params.push(input.categoryId);
    where += ` and exists (select 1 from piece_set_pieces sp
                            join pieces p on p.shop_id = sp.shop_id and p.id = sp.piece_id
                            join categories c on c.shop_id = p.shop_id and c.id = p.category_id
                           where sp.shop_id = s.shop_id and sp.set_id = s.id and c.code = $${params.length})`;
  }
  const q = input.q ?? '';
  if (q !== '') {
    params.push(likeEscape(q));
    const t = `$${params.length}::text`;
    where += ` and (s.name ilike '%' || ${t} || '%' or s.code ilike '%' || ${t} || '%' or t.name ilike '%' || ${t} || '%'
                 or exists (select 1 from piece_set_pieces sp join pieces p on p.shop_id = sp.shop_id and p.id = sp.piece_id
                             where sp.shop_id = s.shop_id and sp.set_id = s.id
                               and (upper(p.tag_no) like '%' || upper(${t}) or p.name ilike '%' || ${t} || '%')))`;
  }
  if (input.minPureG !== undefined) {
    params.push(input.minPureG);
    where += ` and ${PURE_SUM} >= $${params.length}::bigint`;
  }
  if (input.maxPureG !== undefined) {
    params.push(input.maxPureG);
    where += ` and ${PURE_SUM} <= $${params.length}::bigint`;
  }
  if (input.cursor !== undefined) {
    const [sortText, id] = decodeCursor(input.cursor);
    params.push(sortText, id);
    where += ` and (s.created_at, s.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<ItemRow>(`${ITEM_SELECT} where ${where} order by s.created_at desc, s.id desc limit $${params.length}`, params)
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
  return {
    ok: true,
    items: page.map(toItem),
    nextCursor: rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null,
    pageSize,
  };
};

export const readSet: Handler<typeof contract.readSet> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<ItemRow>(`${ITEM_SELECT} where s.shop_id = $1 and upper(s.code) = upper($2)`, [
    ctx.shop.shopId,
    input.setId.trim(),
  ]);
  const row = rows[0];
  if (!row) throw new NotFoundError('Set', input.setId);
  const members = await loadMembers(tx, ctx, row.id);
  const images = await tx.client.query<{ attachment_id: string; file_id: string }>(
    `select a.code as attachment_id, f.code as file_id from attachments a
       join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id and f.removed_at is null
      where a.shop_id = $1 and a.piece_set_id = $2 and a.role = 'photo' order by a.position`,
    [ctx.shop.shopId, row.id],
  );
  return {
    ok: true,
    set: {
      ...toItem(row),
      images: images.rows.map((i) => ({ attachmentId: i.attachment_id, fileId: i.file_id })),
      members: members.map((m) => ({
        tagNo: m.tag_no,
        name: m.name,
        product: m.product,
        grossG: unitsToGrams(Number(m.gross_units)),
        purity: m.purity,
        pureGoldG: unitsToGrams(Number(m.pure_units)),
        photoFileId: m.photo_file_id,
        status: m.status,
      })),
    },
  };
};
