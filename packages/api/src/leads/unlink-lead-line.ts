/**
 * Unlink Lead Line (EP-30-S7, S2, S9): clear the stock route of one line, or with `tagNo` one linked
 * piece of it. Under the lead row lock it refuses a lost lead ("This lead is closed."), a line with
 * no route, a make line (only a job change in EP-19 unroutes that), a tag that is not linked to the
 * line, a piece already sold for this lead, and a line of several pieces when no tag is given. It
 * removes the piece (the route columns are cleared with the last piece; `route_piece_id` moves to the
 * next piece when the first goes), settles the lead state (a converted lead goes back to being
 * worked) and writes one `line_unlinked` entry. No piece row is read or written.
 */
import { type contract, DomainError, LEAD_ROUTE_MESSAGES } from '@goldsmith/shared';
import { updateVersioned } from '../db/versioned.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { loadLead } from './lead-store.js';
import { auditLineRoute, settleLeadState } from './settle-lead-state.js';

export const unlinkLeadLine: Handler<typeof contract.unlinkLeadLine> = async (tx, ctx, input) => {
  const lead = await loadLead(tx.client, ctx.shop, input.leadId, true);
  if (lead.state === 'lost') throw new DomainError(LEAD_ROUTE_MESSAGES.closed);
  const line = (
    await tx.client.query<{ id: string; version: number; route_kind: string | null; route_piece_id: string | null }>(
      `select id, version, route_kind, route_piece_id from lead_items
        where shop_id = $1 and lead_id = $2 and position = $3 for update`,
      [ctx.shop.shopId, lead.id, input.lineNo],
    )
  ).rows[0];
  if (!line) throw new NotFoundError('Lead line', `${lead.code} #${input.lineNo}`);
  if (line.route_kind === null) throw new DomainError(LEAD_ROUTE_MESSAGES.notLinked);
  const pieces = (
    await tx.client.query<{ piece_id: string; tag_no: string; sold: boolean }>(
      `select lp.piece_id, p.tag_no,
              exists (select 1 from stock_out_pieces sp join stock_outs so on so.shop_id = sp.shop_id and so.id = sp.stock_out_id
                       where sp.shop_id = lp.shop_id and sp.piece_id = lp.piece_id and so.lead_id = $2) as sold
         from lead_item_pieces lp join pieces p on p.shop_id = lp.shop_id and p.id = lp.piece_id
        where lp.shop_id = $1 and lp.lead_item_id = $3
        order by lp.position`,
      [ctx.shop.shopId, lead.id, line.id],
    )
  ).rows;
  if (line.route_kind !== 'stock' || pieces.length === 0) throw new DomainError(LEAD_ROUTE_MESSAGES.onlyLinkedCanUnlink);
  let target = pieces[0];
  if (input.tagNo !== undefined) {
    const found = pieces.find((p) => p.tag_no.toUpperCase() === input.tagNo?.toUpperCase());
    if (!found) throw new DomainError(LEAD_ROUTE_MESSAGES.notLinkedToLead(input.tagNo));
    target = found;
  } else if (pieces.length > 1) {
    throw new DomainError(LEAD_ROUTE_MESSAGES.severalPieces);
  }
  if (target.sold) throw new DomainError(LEAD_ROUTE_MESSAGES.soldCannotUnlink(target.tag_no));
  await tx.client.query('delete from lead_item_pieces where shop_id = $1 and lead_item_id = $2 and piece_id = $3', [
    ctx.shop.shopId,
    line.id,
    target.piece_id,
  ]);
  const remaining = pieces.filter((p) => p.piece_id !== target.piece_id);
  if (remaining.length === 0) {
    await updateVersioned(tx.client, ctx.shop, {
      table: 'lead_items',
      id: line.id,
      expectedVersion: line.version,
      set: { route_kind: null, route_piece_id: null, routed_at: null, routed_by: null },
    });
  } else if (line.route_piece_id === target.piece_id) {
    await updateVersioned(tx.client, ctx.shop, {
      table: 'lead_items',
      id: line.id,
      expectedVersion: line.version,
      set: { route_piece_id: remaining[0].piece_id },
    });
  }
  const settled = await settleLeadState(tx, ctx, lead);
  await auditLineRoute(tx, ctx, {
    kind: 'line_unlinked',
    leadCode: lead.code,
    lineNo: input.lineNo,
    ref: target.tag_no,
    summary: `Lead ${lead.code} line ${input.lineNo + 1} unlinked from ${target.tag_no}`,
    before: { state: settled.previous, pieceId: target.tag_no },
    after: { state: settled.state, pieceId: remaining[0]?.tag_no ?? null },
  });
  return {
    ok: true,
    lead: { leadId: lead.code, state: settled.state, version: settled.version, routedCount: settled.routedCount, lineCount: settled.lineCount },
  };
};
