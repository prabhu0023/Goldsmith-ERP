/**
 * Edit proposals (EP-25): propose, the owner's list, one proposal, a piece's edit history and the
 * refusal, for the shop floor and the owner by the central permission check. Update Piece state
 * (src/stock) calls `voidOpenEdits` when a piece is sold or scrapped.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { listEditProposals } from './list-edit-proposals.js';
import { listPieceEditHistory } from './list-piece-edit-history.js';
import { proposeEdit } from './propose-edit.js';
import { readEditProposal } from './read-edit-proposal.js';
import { refuseEdit } from './refuse-edit.js';
export { assertInStockForEdit, assertNotStopped, validateEditValue } from './edit-guards.js';
export { type VoidOpenEdits, voidOpenEdits } from './void-open-edits.js';
export const editHandlers: Handlers<typeof contract> = {
  proposeEdit,
  listEditProposals,
  readEditProposal,
  listPieceEditHistory,
  refuseEdit,
};
