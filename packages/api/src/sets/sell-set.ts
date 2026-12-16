/**
 * Sell Set: every piece of an open set leaves as one stock-out. The set row is locked first, then
 * its pieces in tag order, and every piece must be in stock. If any is not, nothing is written and
 * the refusal names those tags ("Not in stock: TAG-8841, TAG-8850. ..."), so the person removes
 * or swaps them (Remove Piece From Set, Swap Set Piece) and sells again. Otherwise the sale is
 * the existing `stockOut` handler, called as it is on the same transaction: its checks, piece
 * moves to billed, live events, seller count, customer history and `stock_out` audit entry all
 * stay as they are, and the reference, invoice number, seller, customer and lead rules are its.
 * The set then becomes sold, names the stock-out and keeps its pieces as the record of the sale,
 * with one `set_sold` entry and one live event.
 */
import { type contract, DomainError } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import type { Handler } from '../pipeline/registry.js';
import { stockOut } from '../stock/stock-out.js';
import { emitSetChanged, loadMembers, lockSet, SET_MESSAGES } from './set-store.js';

export const sellSet: Handler<typeof contract.sellSet> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const set = await lockSet(tx, ctx, input.setId);
  if (set.status === 'sold') throw new DomainError(SET_MESSAGES.alreadySold(set.code));
  const members = await loadMembers(tx, ctx, set.id);
  if (members.length === 0) throw new DomainError(SET_MESSAGES.emptySet(set.code));
  const { rows: locked } = await tx.client.query<{ tag_no: string; status: string }>(
    `select tag_no, status from pieces where shop_id = $1 and id = any($2::uuid[]) order by tag_no for update`,
    [shopId, members.map((m) => m.piece_id)],
  );
  const missing = locked.filter((p) => p.status !== 'in_stock').map((p) => p.tag_no);
  if (missing.length > 0) throw new DomainError(SET_MESSAGES.missing(missing));
  const tagNos = members.map((m) => m.tag_no);
  const sale = await stockOut(tx, ctx, {
    tagNos,
    reference: input.reference,
    invoiceNo: input.invoiceNo,
    ...(input.sellerId === undefined ? {} : { sellerId: input.sellerId }),
    ...(input.customerId === undefined ? {} : { customerId: input.customerId }),
    ...(input.leadId === undefined ? {} : { leadId: input.leadId }),
  });
  const header = await tx.client.query<{ id: string }>('select id from stock_outs where shop_id = $1 and code = $2', [shopId, sale.id]);
  const sold = await tx.client.query<{ version: number }>(
    `update piece_sets set status = 'sold', stock_out_id = $3, sold_at = $4 where shop_id = $1 and id = $2 returning version`,
    [shopId, set.id, header.rows[0].id, ctx.at],
  );
  await auditChange(tx, ctx, {
    kind: 'set_sold',
    entityId: set.code,
    ref: sale.id,
    summary: `Set ${set.code} ${set.name} sold as ${sale.id} (${tagNos.length === 1 ? '1 piece' : `${tagNos.length} pieces`})`,
    before: { status: 'open', stockOutId: null },
    after: { status: 'sold', stockOutId: sale.id, tags: tagNos },
  });
  await emitSetChanged(tx, ctx, set.code, sold.rows[0].version, tagNos);
  return sale;
};
