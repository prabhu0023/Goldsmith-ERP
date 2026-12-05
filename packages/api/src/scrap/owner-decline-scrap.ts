/**
 * Command Owner decline scrap (EP-27-S7, S11): the owner keeps a parked piece. Lock order: the
 * request, then the piece. A decided request is refused with "This request is already decided.";
 * the piece goes back to in_stock through updatePieceState (EP-22 keeps in_stock_at, so the days in
 * stock carry on; open edits stay open); the request becomes declined with the decider and time.
 * The pool and the ledger are not touched. "Scrap request declined" (scrap.declined) is queued for
 * staff and the owner (G26, EP-27-S10).
 */
import { type contract, DomainError, SCRAP_MESSAGES } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
import { updatePieceState } from '../stock/update-piece-state.js';
import { lockScrapRequest } from './scrap-store.js';
export const ownerDeclineScrap: Handler<typeof contract.ownerDeclineScrap> = async (tx, ctx, input) => {
  const request = await lockScrapRequest(tx, ctx.shop, input.requestId);
  if (request.status !== 'pending') throw new DomainError(SCRAP_MESSAGES.alreadyDecided);
  const versions = await updatePieceState(tx, ctx, { tagNos: [request.tag_no], to: 'in_stock', operation: 'scrap_declined', reason: request.reason });
  await tx.client.query(
    `update scrap_requests set status = 'declined', decided_by_id = $3, decided_by_name = $4, decided_at = $5
      where shop_id = $1 and id = $2`,
    [ctx.shop.shopId, request.id, ctx.by.id, ctx.by.name, ctx.at],
  );
  await appendAudit(tx.client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'scrap_declined',
    entityId: request.code,
    ref: request.tag_no,
    summary: `Scrap request for ${request.tag_no} declined`,
    reason: request.reason,
    before: { status: 'with_owner' },
    after: { status: 'in_stock' },
  });
  await emitLiveEvent(tx, ctx.shop, 'scrap.declined', {
    entityId: request.tag_no,
    entityVersion: versions[request.tag_no],
    at: ctx.at,
    payload: { requestId: request.code },
  });
  return { ok: true };
};
