/**
 * The one seam every EP-23 piece move goes through: stop, reopen, re-check, send-back, release
 * and accept-loss. It locks the parcel's pieces in the `from` states `for update` in tag order,
 * sets their status (and `in_stock_at` once, on `in_stock`) and writes one `piece_state_changed`
 * entry per piece. The caller holds the parcel lock.
 *
 * Release hook for EP-22 (FU-EP23-02): when EP-22 merges, the body is replaced by EP-22's
 * `updatePieceState(tx, ctx, { tagNos, to, operation })` (packages/api/src/stock/update-piece-state.ts),
 * which also emits `parcel.released`. EP-23 emits no `parcel.released` of its own.
 */
import type { PieceStatus } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import type { LockedParcel } from './parcel-store.js';

export type PieceMoveOperation =
  | 'parcel_stop'
  | 'parcel_reopen'
  | 'parcel_recheck'
  | 'parcel_send_back'
  | 'parcel_release'
  | 'parcel_accept_loss';

const STATUS_LABELS: Record<PieceStatus, string> = {
  draft: 'Draft',
  with_owner: 'With owner',
  stopped: 'Stopped',
  in_stock: 'In stock',
  billed: 'Billed',
  scrapped: 'Scrapped',
};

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
  const shopId = ctx.shop.shopId;
  const { rows } = await tx.client.query<{ id: string; tag_no: string; status: PieceStatus }>(
    `select id, tag_no, status from pieces
      where shop_id = $1 and parcel_id = $2 and status = any($3::text[]) and ($4::uuid is null or id = $4)
      order by tag_no
      for update`,
    [shopId, move.parcel.id, [...move.from], move.onlyPieceId ?? null],
  );
  for (const piece of rows) {
    await tx.client.query(
      `update pieces set status = $3, in_stock_at = case when $3 = 'in_stock' then coalesce(in_stock_at, $4) else in_stock_at end
        where shop_id = $1 and id = $2`,
      [shopId, piece.id, move.to, ctx.at],
    );
    await auditChange(tx, ctx, {
      kind: 'piece_state_changed',
      entityId: piece.tag_no,
      ref: move.parcel.code,
      summary: `${piece.tag_no} ${STATUS_LABELS[piece.status]} → ${STATUS_LABELS[move.to]} (${move.operation})`,
      before: { status: piece.status },
      after: { status: move.to, operation: move.operation },
    });
  }
  return rows.map((p) => p.tag_no);
}
