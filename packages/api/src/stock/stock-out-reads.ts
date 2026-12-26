/**
 * Stock-out reads (EP-26-S4, S11, S13): List Stock-outs (newest first, keyset paging on (time, id)),
 * Read Stock-out (one record with its pieces) and Read Stock-out today (pieces out and pure gold
 * since midnight Asia/Kolkata). Counts and gold come from the pieces' integer units; weights go
 * out as four-decimal gram strings. No amount or value is read or returned (pricing is off).
 * Staff and owner; a karigar is refused by the permission check.
 */
import { addShopDays, type contract, shopDate, shopDateTime, shopStartOfDay, unitsToGrams } from '@goldsmith/shared';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
interface ListRow {
  id: string;
  code: string;
  at: Date;
  billing_ref: string;
  invoice_no: string;
  seller_name: string;
  actor_name: string;
  piece_count: number;
  pure_units: string;
  lead_code: string | null;
  customer_code: string | null;
  page_sort: string;
}
interface RecordRow {
  id: string;
  code: string;
  at: Date;
  billing_ref: string;
  invoice_no: string;
  seller_user_id: string;
  seller_name: string;
  actor_user_id: string;
  actor_name: string;
  lead_code: string | null;
  customer_code: string | null;
  estimate_code: string | null;
}
interface PieceRow {
  tag_no: string;
  name: string;
  purity: string | null;
  huid: string | null;
  pure_units: string;
}
export const listStockOuts: Handler<typeof contract.listStockOuts> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  let after = '';
  if (input.cursor !== undefined) {
    const [sortText, id] = decodeCursor(input.cursor);
    params.push(sortText, id);
    after = ' and (s.at, s.id) < ($2::timestamptz, $3::uuid)';
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<ListRow>(
      `select s.id, s.code, s.at, s.billing_ref, s.invoice_no, su.name as seller_name, au.name as actor_name,
              count(p.id)::int as piece_count,
              coalesce(sum(p.gross_units - p.stone_units), 0)::text as pure_units,
              l.code as lead_code, c.code as customer_code, s.at::text as page_sort
         from stock_outs s
         join users su on su.shop_id = s.shop_id and su.id = s.seller_user_id
         join users au on au.shop_id = s.shop_id and au.id = s.actor_user_id
         left join leads l on l.shop_id = s.shop_id and l.id = s.lead_id
         left join customers c on c.shop_id = s.shop_id and c.id = s.customer_id
         left join stock_out_pieces sp on sp.shop_id = s.shop_id and sp.stock_out_id = s.id
         left join pieces p on p.shop_id = sp.shop_id and p.id = sp.piece_id
        where s.shop_id = $1${after}
        group by s.id, su.name, au.name, l.code, c.code
        order by s.at desc, s.id desc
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
      id: r.code,
      at: r.at.toISOString(),
      sellerName: r.seller_name,
      actorName: r.actor_name,
      reference: r.billing_ref,
      invoiceNo: r.invoice_no,
      pieceCount: r.piece_count,
      pureGoldG: unitsToGrams(Number(r.pure_units)),
      leadId: r.lead_code,
      customerId: r.customer_code,
    })),
    nextCursor: rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null,
    pageSize,
  };
};
export const readStockOut: Handler<typeof contract.readStockOut> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const { rows } = await tx.client.query<RecordRow>(
    `select s.id, s.code, s.at, s.billing_ref, s.invoice_no, s.seller_user_id, su.name as seller_name,
            s.actor_user_id, au.name as actor_name, l.code as lead_code, c.code as customer_code, e.code as estimate_code
       from stock_outs s
       left join estimates e on e.shop_id = s.shop_id and e.stock_out_id = s.id
       left join leads l on l.shop_id = s.shop_id and l.id = s.lead_id
       left join customers c on c.shop_id = s.shop_id and c.id = s.customer_id
       join users su on su.shop_id = s.shop_id and su.id = s.seller_user_id
       join users au on au.shop_id = s.shop_id and au.id = s.actor_user_id
      where s.shop_id = $1 and s.code = $2`,
    [shopId, input.stockOutId],
  );
  const row = rows[0];
  if (!row) throw new NotFoundError('Stock-out', input.stockOutId);
  const pieces = await tx.client.query<PieceRow>(
    `select p.tag_no, p.name, p.purity, p.huid, (p.gross_units - p.stone_units)::text as pure_units
       from stock_out_pieces sp
       join pieces p on p.shop_id = sp.shop_id and p.id = sp.piece_id
      where sp.shop_id = $1 and sp.stock_out_id = $2
      order by sp.position`,
    [shopId, row.id],
  );
  const pureUnits = pieces.rows.reduce((sum, p) => sum + Number(p.pure_units), 0);
  return {
    ok: true,
    stockOut: {
      id: row.code,
      at: row.at.toISOString(),
      seller: { userId: row.seller_user_id, name: row.seller_name },
      actor: { userId: row.actor_user_id, name: row.actor_name },
      reference: row.billing_ref,
      invoiceNo: row.invoice_no,
      pieceCount: pieces.rows.length,
      pureGoldG: unitsToGrams(pureUnits),
      leadId: row.lead_code,
      customerId: row.customer_code,
      estimateId: row.estimate_code,
      pieces: pieces.rows.map((p) => ({
        tagNo: p.tag_no,
        name: p.name,
        purity: p.purity,
        huid: p.huid,
        pureGoldG: unitsToGrams(Number(p.pure_units)),
      })),
    },
  };
};
export const readStockOutToday: Handler<typeof contract.readStockOutToday> = async (tx, ctx) => {
  const now = ctx.at.getTime();
  const start = new Date(shopStartOfDay(now));
  const next = new Date(shopDateTime(addShopDays(shopDate(now), 1), 0, 0));
  const { rows } = await tx.client.query<{ pieces_out: number; pure_units: string }>(
    `select count(p.id)::int as pieces_out, coalesce(sum(p.gross_units - p.stone_units), 0)::text as pure_units
       from stock_outs s
       join stock_out_pieces sp on sp.shop_id = s.shop_id and sp.stock_out_id = s.id
       join pieces p on p.shop_id = sp.shop_id and p.id = sp.piece_id
      where s.shop_id = $1 and s.at >= $2 and s.at < $3`,
    [ctx.shop.shopId, start, next],
  );
  return { ok: true, piecesOut: rows[0].pieces_out, pureGoldG: unitsToGrams(Number(rows[0].pure_units)) };
};
