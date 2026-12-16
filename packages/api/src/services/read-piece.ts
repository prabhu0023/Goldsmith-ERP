/**
 * Read Piece (EP-08, FU-013; EP-22-S5): one piece of the caller's shop by its tag number, for the
 * shop floor and the piece drawer. An unknown tag, or another shop's tag, answers not_found.
 * Weights go out as four-decimal gram strings; there is no price. Besides the piece's own fields
 * it gives the drawer's facts: maker, parcel and design by code, days in stock in Asia/Kolkata
 * days, how often the design was reordered, photo file codes, applied edits, the state history
 * and who billed it (EP-22-S6 AC4: the seller's name reaches other browsers through this read;
 * EP-26-S4, S10, S11: the tag matches ignoring case, and the barcode's digits-only form (05260001) finds TAG-0526-0001, a sold piece names its stock-out's seller and
 * gives the stock-out code and tax invoice number, never an amount; EP-27: the pending scrap request; the set it
 * belongs to, open or sold, by code and name).
 */
import { type contract, type PieceState, scannedTagNumber, shopDaysBetween, unitsToGrams } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { readStonesOfPieces } from '../reference/piece-inclusions.js';
interface PieceRow {
  id: string;
  tag_no: string;
  name: string;
  kind: string | null;
  sub_type: string | null;
  collection: string | null;
  style: string | null;
  purity: string | null;
  huid: string | null;
  gross_units: string;
  stone_units: string;
  wax_units: string | null;
  stone_count: number | null;
  size: string | null;
  status: PieceState;
  version: number;
  in_stock_at: Date | null;
  sold_at: Date | null;
  note: string | null;
  maker_code: string | null;
  maker_name: string | null;
  parcel_code: string | null;
  design_code: string | null;
  reorder_count: number | null;
  photo_file_ids: string[];
  stock_out_code: string | null;
  stock_out_invoice_no: string | null;
  seller_name: string | null;
  set_code: string | null;
  set_name: string | null;
  set_status: 'open' | 'sold' | null;
}
interface EditRow {
  field: string;
  before_units: string | null;
  after_units: string | null;
  before_text: string | null;
  after_text: string | null;
  before_count: number | null;
  after_count: number | null;
  proposed_by_name: string | null;
  at: Date | null;
}
interface MoveRow {
  from_status: PieceState;
  to_status: PieceState;
  actor_name: string;
  at: Date;
  reason: string | null;
}
/** An edit's old or new value: grams for a weight field, the count for stone count, else the text. */
const editValue = (units: string | null, count: number | null, text: string | null) =>
  units !== null ? unitsToGrams(Number(units)) : count !== null ? String(count) : (text ?? '');
export const readPiece: Handler<typeof contract.readPiece> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const { rows } = await tx.client.query<PieceRow>(
    `select p.id, p.tag_no, p.name, coalesce(c.name, p.kind) as kind, sub.name as sub_type, p.collection, p.style, p.purity, p.huid, p.gross_units::text as gross_units,
            p.stone_units::text as stone_units, p.wax_units::text as wax_units, p.stone_count, p.size, p.status, p.version, p.in_stock_at, p.sold_at, p.note,
            k.code as maker_code, k.name as maker_name, pa.code as parcel_code, d.code as design_code,
            case when p.design_id is null then null
                 else (select count(*)::int from order_copies oc where oc.shop_id = p.shop_id and oc.design_id = p.design_id)
            end as reorder_count,
            so.code as stock_out_code, so.invoice_no as stock_out_invoice_no, seller.name as seller_name,
            pset.code as set_code, pset.name as set_name, pset.status as set_status,
            array(select f.code from attachments a
                    join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
                   where a.shop_id = p.shop_id and a.piece_id = p.id and a.owner_type = 'piece' and a.role = 'photo'
                     and f.removed_at is null
                   order by a.position) as photo_file_ids
       from pieces p
       left join categories c on c.shop_id = p.shop_id and c.id = p.category_id
       left join category_sub_types sub on sub.shop_id = p.shop_id and sub.id = p.sub_type_id
       left join karigars k on k.shop_id = p.shop_id and k.id = p.made_by_id
       left join parcels pa on pa.shop_id = p.shop_id and pa.id = p.parcel_id
       left join designs d on d.shop_id = p.shop_id and d.id = p.design_id
       left join stock_outs so on so.shop_id = p.shop_id and so.id = p.stock_out_id
       left join users seller on seller.shop_id = so.shop_id and seller.id = so.seller_user_id
       left join piece_set_pieces psp on psp.shop_id = p.shop_id and psp.piece_id = p.id
       left join piece_sets pset on pset.shop_id = psp.shop_id and pset.id = psp.set_id
      where p.shop_id = $1 and p.tag_no = $2`,
    [shopId, scannedTagNumber(input.tagNo)],
  );
  const row = rows[0];
  if (!row) throw new NotFoundError('Piece', input.tagNo);
  const edits = await tx.client.query<EditRow>(
    `select field, before_units::text as before_units, after_units::text as after_units, before_text, after_text,
            before_count, after_count, proposed_by_name, coalesce(decided_at, proposed_at) as at
       from piece_edits where shop_id = $1 and piece_id = $2 and status = 'applied'
      order by coalesce(decided_at, proposed_at) nulls first, id`,
    [shopId, row.id],
  );
  const moves = await tx.client.query<MoveRow>(
    `select from_status, to_status, actor_name, at, reason
       from piece_state_transitions where shop_id = $1 and piece_id = $2
      order by at, id`,
    [shopId, row.id],
  );
  const pending = await tx.client.query<{ code: string; requested_by_name: string | null; requested_at: Date | null }>(
    `select sr.code, coalesce(sr.requested_by_name, u.name) as requested_by_name, sr.requested_at
       from scrap_requests sr left join users u on u.shop_id = sr.shop_id and u.id = sr.requested_by_id
      where sr.shop_id = $1 and sr.piece_id = $2 and sr.status = 'pending'`,
    [shopId, row.id],
  );
  const request = pending.rows[0];
  const history = moves.rows.map((m) => ({ from: m.from_status, to: m.to_status, by: m.actor_name, at: m.at.toISOString(), reason: m.reason }));
  const gross = Number(row.gross_units);
  const stone = Number(row.stone_units);
  // A billed piece stopped counting days when it was sold.
  const stockEnd = row.status === 'billed' && row.sold_at ? row.sold_at : ctx.at;
  return {
    ok: true,
    piece: {
      tagNo: row.tag_no,
      name: row.name,
      kind: row.kind,
      subType: row.sub_type,
      collection: row.collection,
      style: row.style,
      purity: row.purity,
      huid: row.huid,
      grossG: unitsToGrams(gross),
      stoneG: unitsToGrams(stone),
      pureGoldG: unitsToGrams(gross - stone),
      stoneCount: row.stone_count,
      stones: (await readStonesOfPieces(tx.client, [row.id])).get(row.id) ?? [],
      waxG: row.wax_units === null ? null : unitsToGrams(Number(row.wax_units)),
      size: row.size,
      status: row.status,
      version: row.version,
      inStockAt: row.in_stock_at?.toISOString() ?? null,
      soldAt: row.sold_at?.toISOString() ?? null,
      daysInStock: row.in_stock_at ? shopDaysBetween(stockEnd.getTime(), row.in_stock_at.getTime()) : null,
      madeBy: row.maker_code === null ? null : { id: row.maker_code, name: row.maker_name ?? '' },
      parcelId: row.parcel_code,
      designId: row.design_code,
      reorderCount: row.reorder_count,
      soldBy:
        row.status === 'billed'
          ? (row.seller_name ?? [...history].reverse().find((h) => h.to === 'billed')?.by ?? null)
          : null,
      stockOut:
        row.status === 'billed' && row.stock_out_code !== null && row.stock_out_invoice_no !== null
          ? { id: row.stock_out_code, invoiceNo: row.stock_out_invoice_no }
          : null,
      set: row.set_code === null || row.set_name === null || row.set_status === null ? null : { id: row.set_code, name: row.set_name, status: row.set_status },
      scrapRequest:
        request?.requested_at
          ? { id: request.code, requestedBy: request.requested_by_name ?? '', requestedAt: request.requested_at.toISOString() }
          : null,
      photoFileIds: row.photo_file_ids,
      edits: edits.rows.map((e) => ({
        field: e.field,
        before: editValue(e.before_units, e.before_count, e.before_text),
        after: editValue(e.after_units, e.after_count, e.after_text),
        askedBy: e.proposed_by_name,
        at: e.at?.toISOString() ?? null,
      })),
      history,
      note: row.note,
    },
  };
};
