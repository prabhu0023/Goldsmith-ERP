/**
 * The one seam every EP-23 piece move goes through: stop, reopen, re-check, send-back, release
 * and accept-loss. It picks the parcel's pieces in the `from` states (in tag order) and hands them
 * to EP-22's `updatePieceState` (packages/api/src/stock/update-piece-state.ts), the one writer of
 * `pieces.status`. That checks the transition table, sets `in_stock_at` once, writes one
 * `piece_state_transitions` row and one `piece_state_changed` entry per piece, and emits
 * `parcel.released` when the pieces enter stock (FU-EP23-02). The caller holds the parcel lock.
 */
import type { PieceStatus } from '@goldsmith/shared';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { updatePieceState } from '../stock/update-piece-state.js';
import type { LockedParcel } from './parcel-store.js';
export type PieceMoveOperation =
  | 'parcel_stop'
  | 'parcel_reopen'
  | 'parcel_recheck'
  | 'parcel_send_back'
  | 'parcel_release'
  | 'parcel_accept_loss';

export interface PieceMove {
  parcel: Pick<LockedParcel, 'id' | 'code'>;
  from: readonly PieceStatus[];
  to: PieceStatus;
  operation: PieceMoveOperation;
  /** Move only this piece (uuid), e.g. the re-check piece. */
  onlyPieceId?: string;
}

/** Move the parcel's pieces; returns the tag numbers moved, in tag order. */
export async function moveParcelPieces(tx: Tx, ctx: OperationCtx, move: PieceMove): Promise<string[]> {
  const { rows } = await tx.client.query<{ tag_no: string }>(
    `select tag_no from pieces
      where shop_id = $1 and parcel_id = $2 and status = any($3::text[]) and ($4::uuid is null or id = $4)
      order by tag_no`,
    [ctx.shop.shopId, move.parcel.id, [...move.from], move.onlyPieceId ?? null],
  );
  const tagNos = rows.map((p) => p.tag_no);
  if (tagNos.length > 0) await updatePieceState(tx, ctx, { tagNos, to: move.to, operation: move.operation });
  return tagNos;
}
