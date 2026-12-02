/**
 * Create Stock-out (EP-26-S2, S3, S5, S6, S7, S9, S12): one sale of one or more in-stock pieces,
 * in one transaction. Interim behaviour while the owner questions are open (FU-EP26-03): exactly
 * one seller, no customer, no uniqueness or format rule on the reference or invoice number, and
 * no undo. Pricing is off: no amount or value is read, stored or audited.
 *
 * Order: refuse an empty list, a blank reference and a blank invoice number; check the seller
 * (absent means the signed-in person); resolve the tags (one row each, case-insensitive) and lock
 * the pieces in tag order; refuse the first piece that is not sellable, before anything is written;
 * store the stock-out; move the pieces to billed through updatePieceState (EP-22); call the
 * open-edits seam (S8); add to the seller's sale count; write the stock_out audit entry.
 */
import { checkPieceTransition, type contract, DomainError, type PieceState } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { updatePieceState } from './update-piece-state.js';
import { voidOpenEditsForSale } from './void-open-edits-for-sale.js';
const STOCK_OUT_MESSAGES = {
  noPieces: 'Add the pieces that are leaving.',
  noReference: 'Enter the reference number.',
  noInvoice: 'Enter the tax invoice number from your billing book.',
  badSeller: 'Pick an active staff member as the seller.',
  notInStock: (tag: string) => `${tag} is not in stock.`,
} as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
interface LockedPiece {
  tag_no: string;
  id: string;
  status: PieceState;
  prev_status: PieceState | null;
}
export const stockOut: Handler<typeof contract.stockOut> = async (tx, ctx, input) => {
  const reference = input.reference.trim();
  const invoiceNo = input.invoiceNo.trim();
  if (input.tagNos.length === 0) throw new DomainError(STOCK_OUT_MESSAGES.noPieces);
  if (reference === '') throw new DomainError(STOCK_OUT_MESSAGES.noReference);
  if (invoiceNo === '') throw new DomainError(STOCK_OUT_MESSAGES.noInvoice);
  const shopId = ctx.shop.shopId;
  const sellerId = input.sellerId === undefined ? ctx.by.id : input.sellerId;
  if (!UUID.test(sellerId)) throw new DomainError(STOCK_OUT_MESSAGES.badSeller);
  const { rows: sellers } = await tx.client.query<{ id: string; name: string }>(
    `select id, name from users
      where shop_id = $1 and id = $2 and status = 'active' and role in ('staff', 'owner')`,
    [shopId, sellerId],
  );
  if (!sellers[0]) throw new DomainError(STOCK_OUT_MESSAGES.badSeller);
  const seller = sellers[0];
  // Each tag once, in the order it was entered; matched ignoring case.
  const entered: string[] = [];
  const seen = new Set<string>();
  for (const tag of input.tagNos) {
    const key = tag.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entered.push(tag);
  }
  const { rows: locked } = await tx.client.query<LockedPiece>(
    `select id, tag_no, status, prev_status from pieces
      where shop_id = $1 and upper(tag_no) = any($2::text[])
      order by tag_no for update`,
    [shopId, entered.map((t) => t.toUpperCase())],
  );
  const byUpper = new Map(locked.map((p) => [p.tag_no.toUpperCase(), p]));
  const pieces = entered.map((tag) => {
    const piece = byUpper.get(tag.toUpperCase());
    if (!piece) throw new NotFoundError('Piece', tag);
    return piece;
  });
  for (const piece of locked) {
    if (piece.status === 'draft' || piece.status === 'with_owner') {
      throw new DomainError(STOCK_OUT_MESSAGES.notInStock(piece.tag_no));
    }
    const refusal = checkPieceTransition(piece.tag_no, piece.status, piece.prev_status, 'billed');
    if (refusal) throw new DomainError(refusal);
  }
  const tagNos = pieces.map((p) => p.tag_no);
  const code = await nextCode(tx.client, ctx.shop, { table: 'stock_outs', prefix: 'SO', pad: 3 });
  const header = await insertScoped<{ id: string }>(tx.client, ctx.shop, 'stock_outs', {
    code,
    seller_user_id: seller.id,
    actor_user_id: ctx.by.id,
    billing_ref: reference,
    invoice_no: invoiceNo,
    at: ctx.at,
  });
  for (const [position, piece] of pieces.entries()) {
    await insertScoped(tx.client, ctx.shop, 'stock_out_pieces', { stock_out_id: header.id, piece_id: piece.id, position });
  }
  await updatePieceState(tx, ctx, { tagNos, to: 'billed', operation: 'stock_out', stockOutId: header.id });
  await voidOpenEditsForSale(tx, ctx, { tagNos, stockOutCode: code });
  await tx.client.query(
    `insert into seller_sales_counts (shop_id, user_id, sales_count) values ($1, $2, $3)
     on conflict (shop_id, user_id) do update set sales_count = seller_sales_counts.sales_count + excluded.sales_count`,
    [shopId, seller.id, tagNos.length],
  );
  await appendAudit(tx.client, {
    shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'stock_out',
    entityType: 'stock_out',
    entityId: code,
    summary: `${tagNos.length === 1 ? '1 piece' : `${tagNos.length} pieces`} out · ${invoiceNo}`,
    detail: JSON.stringify({ sellerId: seller.id, sellerName: seller.name, reference, invoiceNo, tags: tagNos }),
    before: { pieces: tagNos.map((tagNo) => ({ tagNo, status: 'in_stock' })) },
    after: { stockOutId: code, pieces: tagNos.map((tagNo) => ({ tagNo, status: 'billed' })) },
  });
  return { ok: true, id: code };
};
