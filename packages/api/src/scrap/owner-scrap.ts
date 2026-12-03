/**
 * Command Owner scrap (EP-27-S6, S8, S11, closing FU-044): the owner marks a parked piece as scrap,
 * and its net gold goes back in the pool, in one transaction. Lock order: the pool first
 * (docs/setup/metal-pool.md), then the request, then the piece. A decided request is refused with
 * "This request is already decided."; the piece moves to scrapped through updatePieceState (EP-22:
 * voids the piece's open edits, queues piece.scrapped); postRecovery (EP-18) puts the net gold
 * (gross minus stones, integer units) in the pool; the request keeps the decider, the time and the
 * pool entry code. Any refusal or failure rolls everything back, so the request stays pending.
 * Nothing is booked to a karigar ledger.
 */
import { type contract, DomainError, SCRAP_MESSAGES, unitsToGrams } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { lockPool } from '../pool/lock-pool.js';
import { postRecovery } from '../pool/post-recovery.js';
import type { Handler } from '../pipeline/registry.js';
import { updatePieceState } from '../stock/update-piece-state.js';
import { lockScrapRequest } from './scrap-store.js';
export const ownerScrap: Handler<typeof contract.ownerScrap> = async (tx, ctx, input) => {
  const pool = await lockPool(tx, ctx.shop);
  const before = pool.balanceUnits;
  const request = await lockScrapRequest(tx, ctx.shop, input.requestId);
  if (request.status !== 'pending') throw new DomainError(SCRAP_MESSAGES.alreadyDecided);
  await updatePieceState(tx, ctx, { tagNos: [request.tag_no], to: 'scrapped', operation: 'scrap_marked', reason: request.reason });
  const entry = await postRecovery(tx, ctx, { tagNo: request.tag_no });
  await tx.client.query(
    `update scrap_requests set status = 'scrapped', decided_by_id = $3, decided_by_name = $4, decided_at = $5, pool_entry_code = $6
      where shop_id = $1 and id = $2`,
    [ctx.shop.shopId, request.id, ctx.by.id, ctx.by.name, ctx.at, entry.code],
  );
  const netUnits = entry.balanceUnits - before;
  await appendAudit(tx.client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'scrap_marked',
    entityId: request.code,
    ref: request.tag_no,
    summary: `${request.tag_no} marked as scrap · ${unitsToGrams(netUnits)} g back in the pool`,
    detail: `Asked by ${request.requested_by_name ?? 'someone'}: ${request.reason}`,
    before: { status: 'with_owner', balanceG: before },
    after: { status: 'scrapped', balanceG: entry.balanceUnits, netG: netUnits, poolEntry: entry.code },
  });
  return { ok: true };
};
