/**
 * Create Stock-out (EP-26-S2, S3, S5, S6, S7, S9, S12): one sale of one or more in-stock pieces,
 * in one transaction. Interim behaviour while the owner questions are open (FU-EP26-03): exactly
 * one seller, no customer, no uniqueness or format rule on the reference or invoice number, and
 * no undo. Pricing is off: no amount or value is read, stored or audited.
 *
 * Only the owner and a staff member in the finance team may do it; the first statement refuses anyone else, so
 * sellSet, lead sales and memo sales are covered too.
 *
 * Order: refuse an empty list, a blank reference and a blank invoice number; check the seller
 * (absent means the signed-in person); resolve the tags (one row each, case-insensitive) and lock
 * the pieces in tag order; refuse the first piece that is not sellable, before anything is written;
 * store the stock-out; move the pieces to billed through updatePieceState (EP-22, which also voids
 * the open edit proposals of the pieces, EP-25-S11: S8); add to the seller's sale count; write the stock_out audit entry.
 *
 * A sale of pieces out on approval passes the memo code as `approvalId`. The memo is locked first (before
 * the customer and the pieces, the lead branch's order discipline); it cannot be combined with a lead; the
 * customer is the memo's; every tag must be an `out` line of that memo (a held line waits for the owner, a
 * settled line or a closed memo is refused). After the pieces are billed the chosen lines are marked sold
 * with the stock-out, one approval_piece_sold entry is written, and the memo closes when no line is left
 * out or held. Without an approvalId an on_approval piece is refused and named with its memo.
 *
 * The finance sale of an estimate passes the estimate code as `estimateId`. The estimate is locked first
 * (before the customer and the pieces); it cannot be combined with a lead or a memo; it must be approved
 * (a pending one is refused, a sold one is refused); the customer is the estimate's; the tags must be
 * exactly the estimate's pieces. After the pieces are billed the estimate becomes sold with the stock-out
 * and one estimate_sold entry is written. A second sale of the same estimate is refused.
 */
import {
  APPROVAL_MESSAGES,
  assertCanRoute,
  checkPieceTransition,
  type contract,
  DomainError,
  ESTIMATE_MESSAGES,
  LEAD_ROUTE_MESSAGES,
  type PieceState,
  TEAM_MESSAGES,
} from '@goldsmith/shared';
import { closeIfSettled, lineRefusal, loadApprovalForUpdate } from '../approvals/approval-store.js';
import { appendAudit } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { loadCustomerForUpdate } from '../customers/customer-store.js';
import { loadEstimateForUpdate } from '../estimates/estimate-store.js';
import { loadLead } from '../leads/lead-store.js';
import { settleLeadState } from '../leads/settle-lead-state.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { mayActAs } from '../users/team-access.js';
import { updatePieceState } from './update-piece-state.js';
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
  // Every stock-out path (lead, memo, set, estimate) comes through here: finance staff and owners only.
  if (!(await mayActAs(tx.client, ctx.shop.shopId, ctx.by.id, 'finance'))) throw new DomainError(TEAM_MESSAGES.stockOutFinance);
  const reference = input.reference.trim();
  const invoiceNo = input.invoiceNo.trim();
  if (input.tagNos.length === 0) throw new DomainError(STOCK_OUT_MESSAGES.noPieces);
  if (reference === '') throw new DomainError(STOCK_OUT_MESSAGES.noReference);
  if (invoiceNo === '') throw new DomainError(STOCK_OUT_MESSAGES.noInvoice);
  const shopId = ctx.shop.shopId;
  if (input.approvalId !== undefined && input.leadId !== undefined) throw new DomainError(APPROVAL_MESSAGES.memoAndLead);
  if (input.estimateId !== undefined && input.leadId !== undefined) throw new DomainError(ESTIMATE_MESSAGES.estimateAndLead);
  if (input.estimateId !== undefined && input.approvalId !== undefined) throw new DomainError(ESTIMATE_MESSAGES.estimateAndMemo);
  // The sale of an estimate: the estimate is locked before the customer and the pieces.
  const estimate = input.estimateId === undefined ? null : await loadEstimateForUpdate(tx, ctx.shop, input.estimateId);
  if (estimate) {
    if (estimate.status === 'sold') throw new DomainError(ESTIMATE_MESSAGES.alreadySold(estimate.code));
    if (estimate.status !== 'approved') throw new DomainError(ESTIMATE_MESSAGES.notApproved(estimate.code));
    if (input.customerId !== undefined && input.customerId !== estimate.customer_code) {
      throw new DomainError(ESTIMATE_MESSAGES.wrongCustomer);
    }
  }
  // A sale of pieces on approval: the memo is locked before the customer and the pieces.
  const memo = input.approvalId === undefined ? null : await loadApprovalForUpdate(tx, ctx.shop, input.approvalId);
  if (memo && input.customerId !== undefined && input.customerId !== memo.customer_code) {
    throw new DomainError(APPROVAL_MESSAGES.customerMismatch);
  }
  // A sale for a lead (EP-30): the lead row is locked first, then the pieces in tag order (the link's order).
  const lead = input.leadId === undefined ? null : await loadLead(tx.client, ctx.shop, input.leadId, true);
  if (lead) assertCanRoute(lead.state);
  let customer: { id: string } | null = null;
  if (memo) customer = await loadCustomerForUpdate(tx, ctx.shop, memo.customer_code);
  else if (estimate) customer = await loadCustomerForUpdate(tx, ctx.shop, estimate.customer_code);
  else if (input.customerId !== undefined) customer = await loadCustomerForUpdate(tx, ctx.shop, input.customerId);
  else if (lead) {
    const own = await tx.client.query<{ code: string }>(
      `select c.code from leads l join customers c on c.shop_id = l.shop_id and c.id = l.customer_id and c.status = 'active'
        where l.shop_id = $1 and l.id = $2`,
      [shopId, lead.id],
    );
    if (!own.rows[0]) throw new DomainError(LEAD_ROUTE_MESSAGES.needCustomer);
    customer = await loadCustomerForUpdate(tx, ctx.shop, own.rows[0].code);
  }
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
  if (estimate) {
    // The sale lists exactly the pieces of the estimate: no piece missing, none added.
    const { rows: lines } = await tx.client.query<{ piece_id: string }>(
      `select piece_id from estimate_lines where shop_id = $1 and estimate_id = $2`,
      [shopId, estimate.id],
    );
    const wanted = new Set(lines.map((l) => l.piece_id));
    if (wanted.size !== pieces.length || pieces.some((p) => !wanted.has(p.id))) {
      throw new DomainError(ESTIMATE_MESSAGES.mustSellAll(estimate.code));
    }
  }
  if (memo) {
    // Every tag is a line of this memo that is still out; a closed memo has no such line.
    const { rows: lines } = await tx.client.query<{ piece_id: string; status: 'out' | 'held' | 'returned' | 'sold' }>(
      `select piece_id, status from approval_pieces where shop_id = $1 and approval_id = $2 and piece_id = any($3::uuid[]) for update`,
      [shopId, memo.id, pieces.map((p) => p.id)],
    );
    const lineOf = new Map(lines.map((l) => [l.piece_id, l.status]));
    for (const piece of pieces) {
      const status = lineOf.get(piece.id);
      if (status === undefined) throw new DomainError(APPROVAL_MESSAGES.notOnMemo(piece.tag_no));
      const refusal = lineRefusal(piece.tag_no, status);
      if (refusal) throw new DomainError(refusal);
    }
  }
  if (lead) {
    const linked = await tx.client.query<{ piece_id: string }>(
      `select lp.piece_id from lead_item_pieces lp join lead_items i on i.shop_id = lp.shop_id and i.id = lp.lead_item_id
        where lp.shop_id = $1 and i.lead_id = $2 and lp.piece_id = any($3::uuid[])`,
      [shopId, lead.id, pieces.map((p) => p.id)],
    );
    const onLead = new Set(linked.rows.map((r) => r.piece_id));
    const stray = pieces.find((p) => !onLead.has(p.id));
    if (stray) throw new DomainError(LEAD_ROUTE_MESSAGES.notLinkedToLead(stray.tag_no));
    // A linked piece already sold through another stock-out is refused with its own sentence; one sold for this lead falls to "not in stock".
    const other = await tx.client.query<{ tag_no: string }>(
      `select p.tag_no from pieces p
        where p.shop_id = $1 and p.id = any($2::uuid[]) and p.status = 'billed'
          and not exists (select 1 from stock_out_pieces sp join stock_outs so on so.shop_id = sp.shop_id and so.id = sp.stock_out_id
                           where sp.shop_id = p.shop_id and sp.piece_id = p.id and so.lead_id = $3)
        order by p.tag_no`,
      [shopId, pieces.map((p) => p.id), lead.id],
    );
    if (other.rows[0]) throw new DomainError(LEAD_ROUTE_MESSAGES.soldElsewhere(other.rows[0].tag_no));
  }
  for (const piece of locked) {
    if (piece.status === 'draft' || piece.status === 'with_owner') {
      throw new DomainError(STOCK_OUT_MESSAGES.notInStock(piece.tag_no));
    }
    if (piece.status === 'on_approval' && !memo) {
      const { rows } = await tx.client.query<{ code: string }>(
        `select a.code from approval_pieces ap join approvals a on a.shop_id = ap.shop_id and a.id = ap.approval_id
          where ap.shop_id = $1 and ap.piece_id = $2 and ap.status in ('out', 'held')`,
        [shopId, piece.id],
      );
      throw new DomainError(APPROVAL_MESSAGES.onApproval(piece.tag_no, rows[0]?.code ?? 'a memo'));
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
    lead_id: lead?.id ?? null,
    customer_id: customer?.id ?? null,
  });
  for (const [position, piece] of pieces.entries()) {
    await insertScoped(tx.client, ctx.shop, 'stock_out_pieces', { stock_out_id: header.id, piece_id: piece.id, position });
  }
  await updatePieceState(tx, ctx, { tagNos, to: 'billed', operation: 'stock_out', stockOutId: header.id });
  if (customer) {
    // The customer's purchase list (G13): one row per piece, after the rows it has.
    await tx.client.query(
      `insert into customer_history (shop_id, customer_id, position, tag_no, name, pure_units, on_at)
       select $1, $2, (select coalesce(max(position) + 1, 0) from customer_history where shop_id = $1 and customer_id = $2) + (t.ord - 1),
              p.tag_no, p.name, p.gross_units - p.stone_units, $4
         from unnest($3::uuid[]) with ordinality as t(piece_id, ord)
         join pieces p on p.shop_id = $1 and p.id = t.piece_id`,
      [shopId, customer.id, pieces.map((p) => p.id), ctx.at],
    );
  }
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
  if (memo) {
    await tx.client.query(
      `update approval_pieces set status = 'sold', stock_out_id = $3, sold_at = $4
        where shop_id = $1 and approval_id = $2 and piece_id = any($5::uuid[])`,
      [shopId, memo.id, header.id, ctx.at, pieces.map((p) => p.id)],
    );
    await appendAudit(tx.client, {
      shopId,
      at: ctx.at,
      actor: { kind: 'user', ...ctx.by },
      kind: 'approval_piece_sold',
      entityId: memo.code,
      ref: code,
      summary: `${memo.code}: ${tagNos.length === 1 ? '1 piece' : `${tagNos.length} pieces`} sold (${code})`,
      detail: JSON.stringify({ tags: tagNos }),
      before: { lineStatus: 'out' },
      after: { lineStatus: 'sold', stockOutId: code },
    });
    await closeIfSettled(tx, ctx, memo);
  }
  if (estimate) {
    await tx.client.query(`update estimates set status = 'sold', stock_out_id = $3, sold_at = $4 where shop_id = $1 and id = $2`, [
      shopId,
      estimate.id,
      header.id,
      ctx.at,
    ]);
    await appendAudit(tx.client, {
      shopId,
      at: ctx.at,
      actor: { kind: 'user', ...ctx.by },
      kind: 'estimate_sold',
      entityId: estimate.code,
      ref: code,
      summary: `${estimate.code}: ${tagNos.length === 1 ? '1 piece' : `${tagNos.length} pieces`} sold (${code})`,
      detail: JSON.stringify({ tags: tagNos }),
      before: { status: 'approved' },
      after: { status: 'sold', stockOutId: code },
    });
  }
  if (lead) {
    const settled = await settleLeadState(tx, ctx, lead);
    await appendAudit(tx.client, {
      shopId,
      at: ctx.at,
      actor: { kind: 'user', ...ctx.by },
      kind: 'lead_sold_from_stock',
      entityType: 'lead',
      entityId: lead.code,
      ref: code,
      summary: `Lead ${lead.code}: ${tagNos.length === 1 ? '1 piece' : `${tagNos.length} pieces`} sold from stock (${code})`,
      detail: JSON.stringify({ tags: tagNos }),
      before: { state: settled.previous },
      after: { state: settled.state, stockOutId: code, tags: tagNos },
    });
  }
  return { ok: true, id: code };
};
