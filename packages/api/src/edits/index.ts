/**
 * Edit proposals (EP-25): propose, the owner's list, one proposal, a piece's edit history, the
 * refusal, and the token steps (agree, apply), for the shop floor and the owner by the central
 * permission check. Update Piece state (src/stock) calls `voidOpenEdits` when a piece is sold or
 * scrapped.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { createApplyEdit } from './apply-edit.js';
import type { EditHandlerDeps } from './edit-deps.js';
import { listEditProposals } from './list-edit-proposals.js';
import { listPieceEditHistory } from './list-piece-edit-history.js';
import { createOwnerAgreeEdit } from './owner-agree-edit.js';
import { proposeEdit } from './propose-edit.js';
import { readEditProposal } from './read-edit-proposal.js';
import { refuseEdit } from './refuse-edit.js';
export type { EditHandlerDeps } from './edit-deps.js';
export { assertInStockForEdit, assertNotStopped, validateEditValue } from './edit-guards.js';
export {
  disabledEditTokenSender,
  type EditTokenMessage,
  type EditTokenSender,
  type EditTokenSendResult,
  StubEditTokenSender,
  whatsAppEditTokenSender,
} from './edit-token-sender.js';
export { type VoidOpenEdits, voidOpenEdits } from './void-open-edits.js';
/** The edit operations; the token steps read `deps` when they run. */
export function createEditHandlers(deps: EditHandlerDeps = {}): Handlers<typeof contract> {
  return {
    proposeEdit,
    listEditProposals,
    readEditProposal,
    listPieceEditHistory,
    refuseEdit,
    ownerAgreeEdit: createOwnerAgreeEdit(deps),
    applyEdit: createApplyEdit(deps),
  };
}
