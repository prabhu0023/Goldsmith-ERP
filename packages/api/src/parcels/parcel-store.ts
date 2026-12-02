/**
 * Parcel rows for the intake operations (EP-21): the row lock every write takes first, the open
 * check (stopped and released, S13), the stage recompute and the every-piece-checked rule that
 * EP-23's release calls (S8 AC4, FU-EP21-04).
 */
import { DomainError, PARCEL_MESSAGES, parcelStage, type ParcelStatus } from '@goldsmith/shared';
import { StaleWriteError } from '../db/versioned.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
export interface LockedParcel {
  id: string;
  code: string;
  karigar_id: string;
  job_id: string | null;
  po_ref: string | null;
  arrived_at: Date | null;
  stage: number;
  status: ParcelStatus;
  resolution: 'sent_back' | 'rechecking' | 'loss_accepted' | null;
  recheck_piece_id: string | null;
  version: number;
}
/** The parcel with this code, locked `for update` until the transaction ends; else not_found. */
export async function lockParcel(tx: Tx, ctx: OperationCtx, code: string): Promise<LockedParcel> {
  const { rows } = await tx.client.query<LockedParcel>(
    `select id, code, karigar_id, job_id, po_ref, arrived_at, stage, status, resolution, recheck_piece_id, version
       from parcels where shop_id = $1 and code = $2 for update`,
    [ctx.shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Parcel', code);
  return rows[0];
}
/**
 * Refuse a change to a released parcel, or to a stopped one, except the re-tag of the one piece
 * the owner asked to re-check (`pieceId` is that piece's uuid, S13 AC4).
 */
export function assertParcelOpen(parcel: LockedParcel, { pieceId }: { pieceId?: string } = {}): void {
  if (parcel.status === 'released') throw new DomainError(PARCEL_MESSAGES.released);
  if (parcel.status !== 'stopped') return;
  const recheck = parcel.resolution === 'rechecking' && pieceId !== undefined && parcel.recheck_piece_id === pieceId;
  if (!recheck) throw new DomainError(PARCEL_MESSAGES.stopped);
}
export function assertParcelVersion(parcel: LockedParcel, expectedVersion: number): void {
  if (parcel.version !== expectedVersion) throw new StaleWriteError('Parcel', parcel.code, expectedVersion);
}
export interface ParcelCounts {
  weighings: number;
  tagged: number;
  expected: number;
}
/** Weighings, pieces and manifest items of the parcel, counted (never from weight, S10). */
export async function parcelCounts(tx: Tx, ctx: OperationCtx, parcelId: string): Promise<ParcelCounts> {
  const { rows } = await tx.client.query<ParcelCounts>(
    `select (select count(*) from parcel_weighings where shop_id = $1 and parcel_id = $2)::int as weighings,
            (select count(*) from pieces where shop_id = $1 and parcel_id = $2)::int as tagged,
            (select coalesce(sum(item_count), 0) from parcel_manifest_rows where shop_id = $1 and parcel_id = $2)::int as expected`,
    [ctx.shop.shopId, parcelId],
  );
  return rows[0];
}
/**
 * Set the parcel's stage from its counts (1 weigh, 2 tag, 3 match) and bump its version, so a
 * second writer holding the old version is refused. The verdict stays with EP-23.
 */
export async function recomputeStage(tx: Tx, ctx: OperationCtx, parcel: LockedParcel): Promise<{ stage: number; version: number }> {
  const stage = parcelStage(await parcelCounts(tx, ctx, parcel.id));
  const { rows } = await tx.client.query<{ stage: number; version: number }>(
    'update parcels set stage = $3 where shop_id = $1 and id = $2 returning stage, version',
    [ctx.shop.shopId, parcel.id, stage],
  );
  return rows[0];
}
/**
 * Refuse unless every piece of the parcel has its check row (BR-21-8). EP-23's release calls this
 * inside its own transaction with the parcel locked.
 */
export async function assertEveryPieceChecked(tx: Tx, ctx: OperationCtx, parcelUuid: string): Promise<void> {
  const { rows } = await tx.client.query<{ unchecked: number }>(
    `select count(*)::int as unchecked
       from pieces p
      where p.shop_id = $1 and p.parcel_id = $2
        and not exists (select 1 from parcel_qc_ticks t where t.shop_id = p.shop_id and t.parcel_id = $2 and t.piece_id = p.id)`,
    [ctx.shop.shopId, parcelUuid],
  );
  if (rows[0].unchecked > 0) throw new DomainError(PARCEL_MESSAGES.checkEveryPiece);
}
