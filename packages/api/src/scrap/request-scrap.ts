/**
 * Create Scrap request (EP-27-S1 to S4, S11): a staff member or the owner asks the owner to melt an
 * in-stock piece, in one transaction. Order: lock the piece row; an unknown tag is not found; a
 * piece that is not in stock is refused with "<tag> is not in stock." (sold, stopped, draft,
 * already parked and scrapped pieces alike); then a reason under three characters once trimmed is
 * refused with "Say why it should be scrapped."; then the piece moves to with_owner through
 * updatePieceState (EP-22), the request is stored as pending and one scrap_requested entry is
 * written. "Scrap requested" (scrap.requested) is queued for staff and the owner (G26, EP-27-S10).
 */
import { type contract, DomainError, netUnits, SCRAP_MESSAGES, SCRAP_REASON_MIN, type PieceState } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { updatePieceState } from '../stock/update-piece-state.js';

interface LockedPiece {
  id: string;
  tag_no: string;
  status: PieceState;
  gross_units: string;
  stone_units: string;
}

export const requestScrap: Handler<typeof contract.requestScrap> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const { rows } = await tx.client.query<LockedPiece>(
    `select id, tag_no, status, gross_units::text as gross_units, stone_units::text as stone_units
       from pieces where shop_id = $1 and tag_no = upper($2) for update`,
    [shopId, input.tagNo.trim()],
  );
  const piece = rows[0];
  if (!piece) throw new NotFoundError('Piece', input.tagNo);
  if (piece.status !== 'in_stock') throw new DomainError(SCRAP_MESSAGES.notInStock(piece.tag_no));
  const reason = input.reason.trim();
  if (reason.length < SCRAP_REASON_MIN) throw new DomainError(SCRAP_MESSAGES.sayWhy);
  const code = await nextCode(tx.client, ctx.shop, { table: 'scrap_requests', prefix: 'SR', pad: 3 });
  const versions = await updatePieceState(tx, ctx, { tagNos: [piece.tag_no], to: 'with_owner', operation: 'scrap_requested', reason });
  await insertScoped(tx.client, ctx.shop, 'scrap_requests', {
    code,
    piece_id: piece.id,
    reason,
    requested_by_id: ctx.by.id,
    requested_by_name: ctx.by.name,
    requested_at: ctx.at,
    status: 'pending',
  });
  await appendAudit(tx.client, {
    shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'scrap_requested',
    entityId: code,
    ref: piece.tag_no,
    summary: `Scrap requested for ${piece.tag_no}`,
    reason,
    after: { status: 'pending', netG: netUnits(Number(piece.gross_units), Number(piece.stone_units)) },
  });
  await emitLiveEvent(tx, ctx.shop, 'scrap.requested', {
    entityId: piece.tag_no,
    entityVersion: versions[piece.tag_no],
    at: ctx.at,
    payload: { requestId: code },
  });
  return { ok: true, id: code };
};
