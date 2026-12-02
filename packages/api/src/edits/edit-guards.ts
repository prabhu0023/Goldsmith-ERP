/**
 * The checks a proposal passes on propose, and again on apply (EP-25-S2, S3, S7): the piece is not
 * stopped, it is in stock, and the new value is right for its field and for the piece as it
 * stands now. Value refusals name the `to` input.
 */
import {
  checkEditAgainstPiece,
  DomainError,
  EDIT_MESSAGES,
  type EditableField,
  type EditValue,
  PIECE_MESSAGES,
  parseEditValue,
} from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { ApiError, ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { resolveReference } from '../reference/reference-store.js';
import { assertHuidFree } from '../reference/tag-checks.js';
import type { EditPiece } from './edit-store.js';
/**
 * A stopped piece takes no edit, on any field, on propose and on apply, before any token work.
 * Interim seam until EP-24-S2 lands its stop guard: this uses EP-22's sentence
 * (PIECE_MESSAGES.stopped) and EP-24-S2 replaces the body (FU-EP25-01).
 */
export function assertNotStopped(piece: { tagNo: string; status: string }): void {
  if (piece.status === 'stopped') throw new DomainError(PIECE_MESSAGES.stopped(piece.tagNo));
}
/** Only an in-stock piece takes an edit (S2 AC4). */
export function assertInStockForEdit(piece: { tagNo: string; status: string }): void {
  if (piece.status !== 'in_stock') throw new DomainError(EDIT_MESSAGES.notInStock(piece.tagNo));
}
/** The field's value on the piece today, in the kind of column the edit keeps it in. */
export function currentEditValue(piece: EditPiece, field: EditableField): EditValue {
  switch (field) {
    case 'grossG':
      return { units: piece.grossUnits };
    case 'stoneG':
      return { units: piece.stoneUnits };
    case 'stoneCount':
      return { count: piece.stoneCount ?? 0 };
    case 'purity':
      return { text: piece.purityCode ?? piece.purity ?? '' };
    case 'huid':
      return { text: piece.huid ?? '' };
    case 'name':
      return { text: piece.name };
  }
}
export interface CheckedEditValue {
  before: EditValue;
  after: EditValue;
  /** The purity entry's uuid for a purity edit, else null. */
  purityId: string | null;
}
/**
 * The typed value parsed for its field (S3 AC2, AC3), checked against the piece (same value,
 * stones over gross: S2 AC3, S3 AC1), a purity against the active list (S3 AC4) and a HUID
 * against every other piece (S3 AC5).
 */
export async function validateEditValue(
  tx: Tx,
  shop: ShopContext,
  piece: EditPiece,
  field: EditableField,
  raw: string,
): Promise<CheckedEditValue> {
  const parsed = parseEditValue(field, raw);
  if (!parsed.ok) throw new ValidationError('to', parsed.message);
  const before = currentEditValue(piece, field);
  const after = parsed.value;
  const refusal = checkEditAgainstPiece(field, after, { grossUnits: piece.grossUnits, stoneUnits: piece.stoneUnits, current: before });
  if (refusal) throw new ValidationError('to', refusal);
  let purityId: string | null = null;
  if (field === 'purity' && 'text' in after) purityId = await resolveReference(tx, shop, 'purities', after.text, { field: 'to' });
  if (field === 'huid' && 'text' in after) {
    try {
      await assertHuidFree(tx, shop, after.text, piece.tagNo);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'validation') throw new ValidationError('to', err.message);
      throw err;
    }
  }
  return { before, after, purityId };
}
