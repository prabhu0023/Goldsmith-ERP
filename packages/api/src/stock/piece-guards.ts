/**
 * The piece write freeze (EP-22-S8, BR-22-2, BR-22-7): every path that writes a piece's weights,
 * tag or status checks the locked row with `assertPieceWritable` first. A billed piece's gross,
 * stones, tag and status are locked for good and a scrapped piece's too, with no owner override;
 * a piece out on approval is locked until it comes back or is sold;
 * a stopped piece's weights wait for the owner to clear the problem. Edit apply (EP-25) calls the
 * same check.
 */
import { APPROVAL_MESSAGES, DomainError, PIECE_MESSAGES } from '@goldsmith/shared';

/** The piece fields the freeze covers, by their contract names. */
export type FrozenPieceField = 'grossG' | 'stoneG' | 'tagNo' | 'status';

const WEIGHT_FIELDS: ReadonlySet<FrozenPieceField> = new Set(['grossG', 'stoneG']);

/** Throws the refusal sentence when `fields` may not be written on `piece` in its state. */
export function assertPieceWritable(piece: { tagNo: string; status: string }, fields: readonly FrozenPieceField[]): void {
  if (fields.length === 0) return;
  if (piece.status === 'billed') throw new DomainError(PIECE_MESSAGES.billedLocked(piece.tagNo));
  if (piece.status === 'scrapped') throw new DomainError(PIECE_MESSAGES.scrapped(piece.tagNo));
  if (piece.status === 'on_approval') throw new DomainError(APPROVAL_MESSAGES.weightsLocked(piece.tagNo));
  if (piece.status === 'stopped' && fields.some((f) => WEIGHT_FIELDS.has(f))) {
    throw new DomainError(PIECE_MESSAGES.stopped);
  }
}
