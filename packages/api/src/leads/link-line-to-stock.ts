/**
 * Link Lead Line To Stock (EP-30-S4, S2, S9): route one line of a lead to in-stock pieces, one tag
 * a call, up to the line's quantity (null counts 1); the first piece is also `route_piece_id`. The
 * link is a reference: the piece row is read, never locked or written, so nobody's sale is blocked
 * and the piece keeps its version. Under the lead row lock the handler refuses a lead that needs a
 * glance (the EP-29 sentence) or is lost, a line routed to a make job, a line with all its pieces, a lead that is
 * being made (a lead is sold from stock or made), the same tag twice in the lead, an
 * unknown tag (not_found) and a piece that is not in stock; then it stores the route, settles the
 * lead state, and writes one `line_linked_stock` entry. Any refusal rolls everything back.
 */
import { assertCanRoute, type contract, DomainError, LEAD_ROUTE_MESSAGES } from '@goldsmith/shared';
import { updateVersioned } from '../db/versioned.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { leadRouteFacts, loadLead } from './lead-store.js';
import { auditLineRoute, settleLeadState } from './settle-lead-state.js';
export const linkLeadLineToStock: Handler<typeof contract.linkLeadLineToStock> = async (tx, ctx, input) => {
  const lead = await loadLead(tx.client, ctx.shop, input.leadId, true);
  assertCanRoute(lead.state);
  const line = (
    await tx.client.query<{ id: string; version: number; qty: number | null; route_kind: string | null }>(
      'select id, version, qty, route_kind from lead_items where shop_id = $1 and lead_id = $2 and position = $3 for update',
      [ctx.shop.shopId, lead.id, input.lineNo],
    )
  ).rows[0];
  if (!line) throw new NotFoundError('Lead line', `${lead.code} #${input.lineNo}`);
  if (line.route_kind === 'make') throw new DomainError(LEAD_ROUTE_MESSAGES.alreadyRouted);
  const facts = await leadRouteFacts(tx.client, ctx.shop, lead.id);
  if (facts.makeLines > 0 && facts.stockLines === 0) throw new DomainError(LEAD_ROUTE_MESSAGES.otherKind('make'));
  const linked = (
    await tx.client.query<{ n: number; next: number }>(
      'select count(*)::int as n, coalesce(max(position) + 1, 0)::int as next from lead_item_pieces where shop_id = $1 and lead_item_id = $2',
      [ctx.shop.shopId, line.id],
    )
  ).rows[0];
  const allowed = line.qty ?? 1;
  if (linked.n >= allowed) throw new DomainError(LEAD_ROUTE_MESSAGES.oneLinkLimit(allowed));
  const piece = (
    await tx.client.query<{ id: string; tag_no: string; status: string }>(
      'select id, tag_no, status from pieces where shop_id = $1 and tag_no = upper($2)',
      [ctx.shop.shopId, input.tagNo],
    )
  ).rows[0];
  if (!piece) throw new NotFoundError('Piece', input.tagNo);
  if (piece.status !== 'in_stock') throw new DomainError(LEAD_ROUTE_MESSAGES.notInStock(piece.tag_no));
  const twice = await tx.client.query(
    `select 1 from lead_item_pieces lp join lead_items i on i.shop_id = lp.shop_id and i.id = lp.lead_item_id
      where lp.shop_id = $1 and i.lead_id = $2 and lp.piece_id = $3`,
    [ctx.shop.shopId, lead.id, piece.id],
  );
  if (twice.rows.length > 0) throw new DomainError(LEAD_ROUTE_MESSAGES.alreadyLinkedToLead(piece.tag_no));
  await tx.client.query(
    'insert into lead_item_pieces (shop_id, lead_item_id, piece_id, position, linked_at, linked_by) values ($1, $2, $3, $4, $5, $6)',
    [ctx.shop.shopId, line.id, piece.id, linked.next, ctx.at, ctx.by.id],
  );
  if (line.route_kind === null) {
    await updateVersioned(tx.client, ctx.shop, {
      table: 'lead_items',
      id: line.id,
      expectedVersion: line.version,
      set: { route_kind: 'stock', route_piece_id: piece.id, routed_at: ctx.at, routed_by: ctx.by.id },
    });
  }
  const settled = await settleLeadState(tx, ctx, lead);
  await auditLineRoute(tx, ctx, {
    kind: 'line_linked_stock',
    leadCode: lead.code,
    lineNo: input.lineNo,
    ref: piece.tag_no,
    summary: `Lead ${lead.code} line ${input.lineNo + 1} linked to ${piece.tag_no}`,
    before: { state: settled.previous, pieceId: null },
    after: { state: settled.state, pieceId: piece.tag_no },
  });
  return {
    ok: true,
    lead: { leadId: lead.code, state: settled.state, version: settled.version, routedCount: settled.routedCount, lineCount: settled.lineCount },
  };
};
