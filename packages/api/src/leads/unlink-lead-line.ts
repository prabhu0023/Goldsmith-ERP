/**
 * Unlink Lead Line (EP-30-S7, S2, S9): clear the stock route of one line. Under the lead row lock
 * it refuses a lost lead ("This lead is closed."), a line with no route and a make line (only a job
 * change in EP-19 unroutes that), clears the four route columns, settles the lead state (a
 * converted lead goes back to being worked) and writes one `line_unlinked` entry. No piece row is
 * read or written.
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
    await tx.client.query<{ id: string; version: number; route_kind: string | null; tag_no: string | null }>(
      `select i.id, i.version, i.route_kind, p.tag_no
         from lead_items i left join pieces p on p.shop_id = i.shop_id and p.id = i.route_piece_id
        where i.shop_id = $1 and i.lead_id = $2 and i.position = $3
          for update of i`,
      [ctx.shop.shopId, lead.id, input.lineNo],
    )
  ).rows[0];
  if (!line) throw new NotFoundError('Lead line', `${lead.code} #${input.lineNo}`);
  if (line.route_kind === null) throw new DomainError(LEAD_ROUTE_MESSAGES.notLinked);
  if (line.route_kind !== 'stock' || line.tag_no === null) throw new DomainError(LEAD_ROUTE_MESSAGES.onlyLinkedCanUnlink);
  await updateVersioned(tx.client, ctx.shop, {
    table: 'lead_items',
    id: line.id,
    expectedVersion: line.version,
    set: { route_kind: null, route_piece_id: null, routed_at: null, routed_by: null },
  });
  const settled = await settleLeadState(tx, ctx, lead);
  await auditLineRoute(tx, ctx, {
    kind: 'line_unlinked',
    leadCode: lead.code,
    lineNo: input.lineNo,
    ref: line.tag_no,
    summary: `Lead ${lead.code} line ${input.lineNo + 1} unlinked from ${line.tag_no}`,
    before: { state: settled.previous, pieceId: line.tag_no },
    after: { state: settled.state, pieceId: null },
  });
  return {
    ok: true,
    lead: { leadId: lead.code, state: settled.state, version: settled.version, routedCount: settled.routedCount, lineCount: settled.lineCount },
  };
};
