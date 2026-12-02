/**
 * The seam for "a sale voids the open edits on the pieces sold" (EP-26-S8). Create Stock-out calls
 * it inside its transaction, after the pieces are `billed` and before the sale count and audit
 * entry are written. Today it does nothing: the edit proposals (EP-25-S11, S14) are not on main,
 * so there is no proposal to void and no `piece_edits` code is written here (a piece stays
 * sellable while an edit is open, EP-22 A4).
 *
 * FU-EP26-01: when EP-25-S11 lands, fill this with a call to its void function (reason `sold`), or,
 * if EP-25 voids inside updatePieceState for `to: 'billed'`, delete this file, its call in
 * stock-out.ts and its test.
 */
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
export interface VoidOpenEditsForSale {
  /** The pieces sold, by stored tag number. */
  tagNos: readonly string[];
  /** The stock-out's code ("SO-109"). */
  stockOutCode: string;
}
export async function voidOpenEditsForSale(_tx: Tx, _ctx: OperationCtx, _sale: VoidOpenEditsForSale): Promise<void> {
  // Intentionally empty until EP-25-S11 (FU-EP26-01).
}
