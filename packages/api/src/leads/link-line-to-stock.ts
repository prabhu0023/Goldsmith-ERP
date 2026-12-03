/**
 * Link Lead Line To Stock (EP-30-S4, S2, S9): route one line of a lead to one in-stock piece. The
 * link is a reference: the piece row is read, never locked or written, so nobody's sale is blocked
 * and the piece keeps its version. Under the lead row lock the handler refuses a lead that needs a
 * glance (the EP-29 sentence) or is lost, a line already routed, a line of more than one piece, an
 * unknown tag (not_found) and a piece that is not in stock; then it stores the route, settles the
 * lead state, and writes one `line_linked_stock` entry. Any refusal rolls everything back.
 */
import { assertCanRoute, type contract, DomainError, LEAD_ROUTE_MESSAGES } from '@goldsmith/shared';
import { updateVersioned } from '../db/versioned.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { loadLead } from './lead-store.js';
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
  if (line.route_kind !== null) throw new DomainError(LEAD_ROUTE_MESSAGES.alreadyRouted);
  if (line.qty !== null && line.qty > 1) throw new DomainError(LEAD_ROUTE_MESSAGES.oneLink(line.qty));
  const piece = (
    await tx.client.query<{ id: string; tag_no: string; status: string }>(
      'select id, tag_no, status from pieces where shop_id = $1 and tag_no = upper($2)',
      [ctx.shop.shopId, input.tagNo],
    )
  ).rows[0];
  if (!piece) throw new NotFoundError('Piece', input.tagNo);
  if (piece.status !== 'in_stock') throw new DomainError(LEAD_ROUTE_MESSAGES.notInStock(piece.tag_no));
  await updateVersioned(tx.client, ctx.shop, {
    table: 'lead_items',
    id: line.id,
    expectedVersion: line.version,
    set: { route_kind: 'stock', route_piece_id: piece.id, routed_at: ctx.at, routed_by: ctx.by.id },
  });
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
