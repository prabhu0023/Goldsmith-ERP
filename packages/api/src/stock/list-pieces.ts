/**
 * List Pieces (EP-22-S3, S4): the stock screen's pieces under one chip, newest first, with every
 * chip's count for the whole shop. "Can sell" is `in_stock` by `inStockAt`; "With QC" is
 * WITH_QC_STATES by when the piece was tagged; "Billed" by sale time; "Sold out" counts designs
 * (EP-15-S11, listed by listSoldOutDesigns). The search term is always a parameter: the tag or
 * HUID matches by its end ignoring case ("8841" finds TAG-8841), the name or collection by part.
 * Counts ignore the search. Keyset paging on (sort time desc, id desc). No value field.
 */
import { type contract, normaliseTagNumber, scannedTagNumber, type StockFilter, unitsToGrams, WITH_QC_STATES } from '@goldsmith/shared';
import { SOLD_OUT_SQL } from '../designs/design-store.js';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
interface CardRow {
  id: string;
  tag_no: string;
  name: string;
  purity: string | null;
  style: string | null;
  collection: string | null;
  huid: string | null;
  status: 'draft' | 'with_owner' | 'stopped' | 'in_stock' | 'on_approval' | 'billed' | 'scrapped';
  version: number;
  gross_units: string;
  stone_units: string;
  in_stock_at: Date | null;
  sold_at: Date | null;
  photo_file_id: string | null;
  set_code: string | null;
  set_name: string | null;
  page_sort: string;
}
/** Per chip: the states it shows, and the time it is ordered by (never null, for the cursor). */
const CHIPS: Record<StockFilter, { states: readonly string[]; sort: string }> = {
  can_sell: { states: ['in_stock'], sort: `coalesce(p.in_stock_at, '1970-01-01Z')` },
  with_qc: { states: WITH_QC_STATES, sort: `coalesce(p.tagged_at, p.in_stock_at, '1970-01-01Z')` },
  billed: { states: ['billed'], sort: `coalesce(p.sold_at, '1970-01-01Z')` },
};
/** The term for a LIKE pattern, with its wildcards taken literally. */
const likeEscape = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);
export const listPieces: Handler<typeof contract.listPieces> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const chip = CHIPS[input.filter];
  const params: unknown[] = [ctx.shop.shopId, [...chip.states]];
  const where = ['p.shop_id = $1', 'p.status = any($2::text[])'];
  const q = input.q ?? '';
  if (q !== '') {
    params.push(likeEscape(q));
    const t = `$${params.length}::text`;
    // A scanned barcode is digits only (05260001): it also finds the tag it stands for.
    const scanned = scannedTagNumber(q);
    let scannedTag = '';
    if (scanned !== normaliseTagNumber(q)) {
      params.push(scanned);
      scannedTag = ` or p.tag_no = $${params.length}::text`;
    }
    const tail = input.anywhere ? `'%'` : `''`;
    where.push(`(upper(p.tag_no) like '%' || upper(${t}) || ${tail} or lower(p.huid) like '%' || lower(${t}) || ${tail}
                 or p.name ilike '%' || ${t} || '%' or p.collection ilike '%' || ${t} || '%'${scannedTag})`);
  }
  if (input.cursor !== undefined) {
    const [sortText, id] = decodeCursor(input.cursor);
    params.push(sortText, id);
    where.push(`(${chip.sort}, p.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<CardRow>(
      `select p.id, p.tag_no, p.name, p.purity, p.style, p.collection, p.huid, p.status, p.version,
              p.gross_units::text as gross_units, p.stone_units::text as stone_units, p.in_stock_at, p.sold_at,
              (select f.code from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
                where a.shop_id = p.shop_id and a.piece_id = p.id and a.owner_type = 'piece' and a.role = 'photo'
                  and f.removed_at is null
                order by a.position limit 1) as photo_file_id,
              pset.code as set_code, pset.name as set_name,
              (${chip.sort})::text as page_sort
         from pieces p
         left join piece_set_pieces psp on psp.shop_id = p.shop_id and psp.piece_id = p.id
         left join piece_sets pset on pset.shop_id = psp.shop_id and pset.id = psp.set_id
        where ${where.join(' and ')}
        order by ${chip.sort} desc, p.id desc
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
  const counts = await tx.client.query<{ can_sell: number; with_qc: number; billed: number; sold_out: number }>(
    `select count(*) filter (where p.status = 'in_stock')::int as can_sell,
            count(*) filter (where p.status = any($2::text[]))::int as with_qc,
            count(*) filter (where p.status = 'billed')::int as billed,
            (select count(*)::int from designs d where d.shop_id = $1 and d.status = 'active' and ${SOLD_OUT_SQL}) as sold_out
       from pieces p where p.shop_id = $1`,
    [ctx.shop.shopId, [...WITH_QC_STATES]],
  );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const c = counts.rows[0];
  return {
    ok: true,
    items: page.map((r) => {
      const gross = Number(r.gross_units);
      const stone = Number(r.stone_units);
      return {
        tagNo: r.tag_no,
        name: r.name,
        purity: r.purity,
        style: r.style,
        collection: r.collection,
        huid: r.huid,
        status: r.status,
        version: r.version,
        grossG: unitsToGrams(gross),
        stoneG: unitsToGrams(stone),
        pureGoldG: unitsToGrams(gross - stone),
        inStockAt: r.in_stock_at?.toISOString() ?? null,
        soldAt: r.sold_at?.toISOString() ?? null,
        photoFileId: r.photo_file_id,
        set: r.set_code === null || r.set_name === null ? null : { id: r.set_code, name: r.set_name },
      };
    }),
    nextCursor: rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null,
    pageSize,
    counts: { canSell: c.can_sell, withQc: c.with_qc, soldOut: c.sold_out, billed: c.billed },
  };
};
