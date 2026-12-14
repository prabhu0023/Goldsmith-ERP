/**
 * On approval: the memo operations and their reads; the central permission check decides who may
 * call each operation. The sale of memo pieces is `stockOut` with an approvalId (stock/stock-out.ts).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { createApproval } from './create-approval.js';
import { listApprovals } from './list-approvals.js';
import { ownerDecideApprovalReturn } from './owner-decide-approval-return.js';
import { readApproval } from './read-approval.js';
import { returnApprovalPiece } from './return-approval-piece.js';
export const approvalHandlers: Handlers<typeof contract> = {
  createApproval,
  listApprovals,
  readApproval,
  returnApprovalPiece,
  ownerDecideApprovalReturn,
};
