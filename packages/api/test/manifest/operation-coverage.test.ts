/**
 * Operation coverage guard (EP-40-S5 AC3). Every operation in the production contract and the
 * sign-in contract is listed below with the existing test file that proves each of four things:
 * success, validation refusal, rule refusal (not_found, conflict, rule_refused or an expired
 * link) and permission. A cell is a path under test/, or `n/a` with the reason.
 *
 * The test fails when an operation is missing from the manifest, when a manifest row names an
 * operation that no longer exists, and when a cited file does not exist, does not name the
 * operation (a file marked GENERIC covers every operation by looping over the contract) or shows
 * none of the signals for its column.
 *
 * To add an operation: write its tests, then add one row. The row type is checked by typecheck.
 */
import { existsSync, readFileSync } from 'node:fs';
import { authContract, contract } from '@goldsmith/shared';
import { expect, it } from 'vitest';
const ROOT = new URL('../', import.meta.url);
type Cell = string | { na: string };
interface Row {
  success: Cell;
  validation: Cell;
  refusal: Cell;
  permission: Cell;
}
const MATRIX_VALIDATION = 'manifest/validation-matrix.test.ts';
const MATRIX_PERMISSION = 'permissions/role-matrix.test.ts';
/** Files that cover every operation by looping over the contract instead of naming each one. */
const GENERIC = [MATRIX_VALIDATION, MATRIX_PERMISSION];
const AUTH_PERMISSION = {
  na: 'sign-in operations are public or signed-in only (AUTH_OPERATION_ACCESS, shared/test/permissions.test.ts); no role rule',
};
const row = (success: Cell, validation: Cell, refusal: Cell, permission: Cell = MATRIX_PERMISSION): Row => ({
  success,
  validation,
  refusal,
  permission,
});
const ok = 'No input to validate.';
const MANIFEST: Record<string, Row> = {
  // Leads and jobs
  markLeadLost: row('services/mark-lead-lost.test.ts', 'services/mark-lead-lost.test.ts', 'services/mark-lead-lost.test.ts'),
  // Leads (EP-28)
  createLead: row('leads/create-lead.test.ts', 'leads/create-lead.test.ts', 'leads/create-lead.test.ts', 'leads/create-lead.test.ts'),
  listLeads: row('leads/inbox.test.ts', 'leads/inbox.test.ts', { na: 'no business rule: every tab is a list, an empty one answers items: [] (leads/inbox.test.ts)' }, 'leads/inbox.test.ts'),
  readLead: row('leads/inbox.test.ts', MATRIX_VALIDATION, 'leads/inbox.test.ts', 'leads/inbox.test.ts'),
  startWorkingLead: row('leads/start-working.test.ts', MATRIX_VALIDATION, 'leads/start-working.test.ts', 'leads/start-working.test.ts'),
  // EP-29: keep a lead that needs a glance, close it as not an order.
  confirmLead: row('leads/confirm-lead.test.ts', MATRIX_VALIDATION, 'leads/confirm-lead.test.ts', 'leads/confirm-lead.test.ts'),
  markLeadNotAnOrder: row('leads/not-an-order.test.ts', MATRIX_VALIDATION, 'leads/not-an-order.test.ts', 'leads/not-an-order.test.ts'),
  readLateLeads: row('leads/inbox.test.ts', { na: ok }, { na: 'no business rule: no late lead answers count 0 and sentence null (leads/inbox.test.ts)' }, 'leads/inbox.test.ts'),
  // EP-30: the routes of a lead's lines and the stock that matches a line.
  readLeadRouting: row('leads/lead-routing-reads.test.ts', MATRIX_VALIDATION, 'leads/lead-routing-reads.test.ts', 'leads/lead-routing-reads.test.ts'),
  listLeadLineMatches: row('leads/lead-routing-reads.test.ts', MATRIX_VALIDATION, 'leads/lead-routing-reads.test.ts', 'leads/lead-routing-reads.test.ts'),
  linkLeadLineToStock: row('leads/link-line.test.ts', MATRIX_VALIDATION, 'leads/link-line.test.ts', 'leads/link-line.test.ts'),
  unlinkLeadLine: row('leads/unlink-line.test.ts', MATRIX_VALIDATION, 'leads/unlink-line.test.ts', 'leads/unlink-line.test.ts'),
  listJobRuns: row('services/job-runs.test.ts', MATRIX_VALIDATION, 'services/job-runs.test.ts'),
  retryJobRun: row('services/job-runs.test.ts', MATRIX_VALIDATION, 'services/job-runs.test.ts'),
  // Users
  createUser: row('users/add-user.test.ts', 'users/add-user.test.ts', 'users/add-user.test.ts'),
  resendActivation: row('users/add-user.test.ts', MATRIX_VALIDATION, 'users/add-user.test.ts'),
  updateUserProfile: row('users/edit-user.test.ts', MATRIX_VALIDATION, 'users/edit-user.test.ts'),
  updateUserRole: row('users/role-change.test.ts', MATRIX_VALIDATION, 'users/role-change.test.ts'),
  deactivateUser: row('users/deactivate-reactivate.test.ts', MATRIX_VALIDATION, 'users/deactivate-reactivate.test.ts'),
  reactivateUser: row('users/deactivate-reactivate.test.ts', MATRIX_VALIDATION, 'users/deactivate-reactivate.test.ts'),
  unlockUser: row('users/directory.test.ts', MATRIX_VALIDATION, 'users/directory.test.ts'),
  setUserQc: row('users/user-qc.test.ts', MATRIX_VALIDATION, 'users/user-qc.test.ts'),
  setUserTeams: row('users/user-teams.test.ts', MATRIX_VALIDATION, 'users/user-teams.test.ts'),
  linkKarigar: row('users/link-karigar.test.ts', MATRIX_VALIDATION, 'users/link-karigar.test.ts'),
  listUsers: row('users/directory.test.ts', 'users/directory.test.ts', 'users/directory.test.ts'),
  // Access review (EP-39-S12)
  readAccessReview: row('users/access-review.test.ts', MATRIX_VALIDATION, { na: 'a read with no input: every owner may run it, and a shop with no review yet answers dueAt null (users/access-review.test.ts)' }, 'users/access-review.test.ts'),
  recordAccessReview: row('users/access-review.test.ts', 'users/access-review.test.ts', 'users/access-review.test.ts', 'users/access-review.test.ts'),
  // Customers
  createCustomer: row('customers/add-customer.test.ts', 'customers/add-customer.test.ts', 'customers/add-customer.test.ts', 'customers/customer-access.test.ts'),
  updateCustomer: row('customers/edit-customer.test.ts', 'customers/edit-customer.test.ts', 'customers/edit-customer.test.ts', 'customers/customer-access.test.ts'),
  listCustomers: row('customers/directory.test.ts', MATRIX_VALIDATION, 'customers/directory.test.ts', 'customers/customer-access.test.ts'),
  readCustomer: row('customers/directory.test.ts', MATRIX_VALIDATION, 'customers/directory.test.ts', 'customers/customer-access.test.ts'),
  readCustomerTerms: row('customers/customer-terms.test.ts', MATRIX_VALIDATION, 'customers/customer-terms.test.ts', 'customers/customer-terms.test.ts'),
  setCustomerTerms: row('customers/customer-terms.test.ts', 'customers/customer-terms.test.ts', 'customers/customer-terms.test.ts', 'customers/customer-terms.test.ts'),
  findCustomerByPhone: row('customers/phone-match.test.ts', MATRIX_VALIDATION, { na: 'a phone nobody holds, or too short to be one, answers customer: null, not an error (customers/phone-match.test.ts)' }, 'customers/customer-access.test.ts'),
  recordConsent: row('customers/consent.test.ts', 'customers/consent.test.ts', 'customers/consent.test.ts', 'customers/customer-access.test.ts'),
  listConsentHistory: row('customers/consent-ledger.test.ts', MATRIX_VALIDATION, 'customers/consent-ledger.test.ts', 'customers/consent-ledger.test.ts'),
  eraseCustomer: row('customers/erase-customer.test.ts', 'customers/erase-customer.test.ts', 'customers/erase-customer.test.ts', 'customers/customer-access.test.ts'),
  // Deletion requests (EP-39-S7, S8)
  createDeletionRequest: row('privacy/deletion-requests.test.ts', 'privacy/deletion-requests.test.ts', 'privacy/deletion-requests.test.ts', 'privacy/deletion-requests.test.ts'),
  listDeletionRequests: row('privacy/deletion-requests.test.ts', MATRIX_VALIDATION, 'privacy/deletion-requests.test.ts', 'privacy/deletion-requests.test.ts'),
  decideDeletionRequest: row('privacy/deletion-requests.test.ts', 'privacy/deletion-requests.test.ts', 'privacy/deletion-requests.test.ts', 'privacy/deletion-requests.test.ts'),
  // Karigar master
  onboardKarigar: row('karigars/karigar-writes.test.ts', 'karigars/karigar-writes.test.ts', 'karigars/karigar-writes.test.ts'),
  updateKarigarDetails: row('karigars/karigar-writes.test.ts', 'karigars/karigar-writes.test.ts', 'karigars/karigar-writes.test.ts'),
  updateKarigarWastage: row('karigars/karigar-writes.test.ts', 'karigars/karigar-writes.test.ts', 'karigars/karigar-writes.test.ts'),
  updateKarigarStatus: row('karigars/karigar-writes.test.ts', MATRIX_VALIDATION, 'karigars/karigar-writes.test.ts'),
  linkKarigarAccount: row('karigars/karigar-link.test.ts', 'karigars/karigar-link.test.ts', 'karigars/karigar-link.test.ts'),
  listKarigars: row('karigars/directory.test.ts', 'karigars/directory.test.ts', 'karigars/directory.test.ts'),
  listKarigarPicker: row('karigars/picker-and-profile.test.ts', MATRIX_VALIDATION, 'karigars/picker-and-profile.test.ts'),
  readKarigarScorecard: row('karigars/scorecard.test.ts', MATRIX_VALIDATION, 'karigars/scorecard.test.ts'),
  readMyKarigarProfile: row('karigars/picker-and-profile.test.ts', { na: ok }, 'karigars/picker-and-profile.test.ts'),
  // Karigar jobs
  listMyJobs: row('permissions/karigar-scope.test.ts', 'permissions/karigar-scope.test.ts', 'permissions/karigar-scope.test.ts'),
  readMyJob: row('permissions/karigar-scope.test.ts', MATRIX_VALIDATION, 'permissions/karigar-scope.test.ts'),
  // Order copies and karigar jobs (EP-19)
  createOrderCopyAndJob: row('karigar-jobs/create-order-copy.test.ts', 'karigar-jobs/create-order-copy.test.ts', 'karigar-jobs/create-order-copy.test.ts', 'karigar-jobs/create-order-copy.test.ts'),
  readJob: row('karigar-jobs/job-read.test.ts', MATRIX_VALIDATION, 'karigar-jobs/job-read.test.ts', 'karigar-jobs/job-read.test.ts'),
  readSuggestedGold: row('karigar-jobs/suggested-gold.test.ts', 'karigar-jobs/suggested-gold.test.ts', 'karigar-jobs/suggested-gold.test.ts', 'karigar-jobs/suggested-gold.test.ts'),
  acceptJob: row('karigar-jobs/job-transitions.test.ts', 'karigar-jobs/job-transitions.test.ts', 'karigar-jobs/job-transitions.test.ts'),
  startJob: row('karigar-jobs/job-transitions.test.ts', MATRIX_VALIDATION, 'karigar-jobs/job-transitions.test.ts'),
  markJobReady: row('karigar-jobs/job-transitions.test.ts', MATRIX_VALIDATION, 'karigar-jobs/job-transitions.test.ts'),
  readJobTracker: row('karigar-jobs/tracker.test.ts', 'karigar-jobs/tracker.test.ts', { na: 'no business rule; a karigar refusal is the permission column (karigar-jobs/tracker.test.ts)' }, 'karigar-jobs/tracker.test.ts'),
  readOverdueJobs: row('karigar-jobs/overdue.test.ts', { na: ok }, { na: 'no business rule; a karigar refusal is the permission column (karigar-jobs/overdue.test.ts)' }, 'karigar-jobs/overdue.test.ts'),
  cancelJob: row('karigar-jobs/cancel.test.ts', 'karigar-jobs/cancel.test.ts', 'karigar-jobs/cancel.test.ts', 'karigar-jobs/cancel.test.ts'),
  readJobSettlement: row('karigar-jobs/settle.test.ts', MATRIX_VALIDATION, 'karigar-jobs/settle.test.ts', 'karigar-jobs/settle.test.ts'),
  readReorderDraft: row('karigar-jobs/reorder.test.ts', 'karigar-jobs/reorder.test.ts', 'karigar-jobs/reorder.test.ts', 'karigar-jobs/reorder.test.ts'),
  // Karigar portal (EP-20)
  handOver: row('karigar-portal/hand-over.test.ts', MATRIX_VALIDATION, 'karigar-portal/hand-over.test.ts'),
  readMyBench: row('karigar-portal/my-bench.test.ts', { na: ok }, { na: 'no business rule; the bench is filtered to the caller, not refused (karigar-portal/karigar-allow-list.test.ts)' }, 'karigar-portal/karigar-allow-list.test.ts'),
  // Parcel intake (EP-21)
  recordParcelArrival: row('parcels/arrival.test.ts', 'parcels/arrival.test.ts', 'parcels/arrival.test.ts', 'parcels/no-job.test.ts'),
  addParcelWeighings: row('parcels/trays.test.ts', MATRIX_VALIDATION, 'parcels/trays.test.ts'),
  removeParcelWeighing: row('parcels/trays.test.ts', MATRIX_VALIDATION, 'parcels/trays.test.ts'),
  recordParcelTagWeight: row('parcels/tag-weight.test.ts', 'parcels/tag-weight.test.ts', 'parcels/tag-weight.test.ts'),
  listParcels: row('parcels/list-parcels.test.ts', 'parcels/list-parcels.test.ts', { na: 'no business rule; a karigar refusal is the permission column (parcels/list-parcels.test.ts)' }, 'parcels/list-parcels.test.ts'),
  readParcel: row('parcels/arrival.test.ts', MATRIX_VALIDATION, 'parcels/list-parcels.test.ts', 'parcels/list-parcels.test.ts'),
  saveTag: row('parcels/save-tag.test.ts', 'parcels/save-tag.test.ts', 'parcels/tag-rules.test.ts', 'parcels/tag-rules.test.ts'),
  updateTag: row('parcels/send-back.test.ts', MATRIX_VALIDATION, 'parcels/freeze.test.ts'),
  qcTick: row('parcels/qc-checks.test.ts', MATRIX_VALIDATION, 'parcels/qc-checks.test.ts', 'parcels/qc-checks.test.ts'),
  sendTagBack: row('parcels/send-back.test.ts', 'parcels/send-back.test.ts', 'parcels/send-back.test.ts'),
  // Exact-match gate (EP-23)
  readParcelVerdict: row('match-gate/verdict.test.ts', MATRIX_VALIDATION, 'match-gate/verdict.test.ts', 'match-gate/verdict.test.ts'),
  releaseParcel: row('match-gate/release.test.ts', MATRIX_VALIDATION, 'match-gate/release.test.ts', 'match-gate/release.test.ts'),
  ownerSendBack: row('match-gate/send-back.test.ts', MATRIX_VALIDATION, 'match-gate/send-back.test.ts', 'match-gate/send-back.test.ts'),
  ownerRecheckTag: row('match-gate/recheck.test.ts', MATRIX_VALIDATION, 'match-gate/recheck.test.ts', 'match-gate/recheck.test.ts'),
  ownerAcceptLoss: row('match-gate/accept-loss.test.ts', MATRIX_VALIDATION, 'match-gate/accept-loss.test.ts', 'match-gate/accept-loss.test.ts'),
  readKarigarRecentGaps: row('match-gate/recent-gaps.test.ts', MATRIX_VALIDATION, 'match-gate/recent-gaps.test.ts', 'match-gate/recent-gaps.test.ts'),
  updateJobNote: row('karigar-portal/job-note.test.ts', MATRIX_VALIDATION, 'karigar-portal/job-note.test.ts'),
  // Stop the line (EP-24)
  raiseProblem: row('problems/raise-parcel.test.ts', 'problems/raise-piece.test.ts', 'problems/raise-job.test.ts', 'problems/raise-job.test.ts'),
  clearProblem: row('problems/clear.test.ts', MATRIX_VALIDATION, 'problems/clear.test.ts', 'problems/clear.test.ts'),
  listOpenProblems: row('problems/reads.test.ts', 'problems/reads.test.ts', { na: 'no business rule: no open problem answers items: [] (problems/reads.test.ts)' }, 'problems/reads.test.ts'),
  readProblemsOn: row('problems/reads.test.ts', MATRIX_VALIDATION, 'problems/reads.test.ts', 'problems/reads.test.ts'),
  // Staff Today home (EP-31)
  readTodayCards: row('today/cards-rank.test.ts', { na: ok }, { na: 'no business rule: nothing waiting answers cards: [] (today/cards-stops.test.ts)' }, 'today/cards-rank.test.ts'),
  readShowcaseFigures: row('today/showcase-figures.test.ts', { na: ok }, { na: 'no business rule: an empty floor answers 0 pieces and 0.0000 g (today/showcase-figures.test.ts)' }, 'today/showcase-figures.test.ts'),
  listWishesDueToday: row('today/wishes-due.test.ts', { na: ok }, { na: 'no business rule: no wish due answers count 0 and items: [] (today/wishes-due.test.ts)' }, 'today/wishes-due.test.ts'),
  findPieceByTerm: row('today/find-piece.test.ts', 'today/find-piece.test.ts', { na: 'no business rule: no match answers piece: null (today/find-piece.test.ts)' }, 'today/find-piece.test.ts'),
  // Files
  readFileLinks: row('files/file-links.test.ts', MATRIX_VALIDATION, 'files/file-links.test.ts'),
  createAttachment: row('files/attachments.test.ts', 'files/attachments.test.ts', 'files/attachments.test.ts'),
  deleteAttachment: row('files/attachments.test.ts', MATRIX_VALIDATION, 'files/attachments.test.ts'),
  listAttachments: row('files/attachments.test.ts', MATRIX_VALIDATION, 'files/attachments.test.ts'),
  // Pieces
  readPiece: row('services/read-piece.test.ts', MATRIX_VALIDATION, 'services/read-piece.test.ts'),
  // Stock (EP-22)
  listPieces: row('stock/list-pieces.test.ts', 'stock/list-pieces.test.ts', { na: 'no business rule; a search that matches nothing answers an empty page with the chip counts (stock/list-pieces.test.ts)' }, 'stock/list-pieces.test.ts'),
  readStockTotals: row('stock/stock-totals.test.ts', { na: ok }, { na: 'no business rule; an empty floor answers 0 pieces and 0.0000 g (stock/stock-totals.test.ts)' }, 'stock/stock-totals.test.ts'),
  // Edit proposals (EP-25)
  proposeEdit: row('edits/propose-edit.test.ts', 'edits/propose-edit.test.ts', 'edits/propose-edit.test.ts', 'edits/propose-edit.test.ts'),
  listEditProposals: row('edits/edit-reads.test.ts', 'edits/edit-reads.test.ts', { na: 'no business rule; a decided proposal leaves the list, an empty queue answers items: [] (edits/edit-reads.test.ts)' }, 'edits/edit-reads.test.ts'),
  readEditProposal: row('edits/edit-reads.test.ts', MATRIX_VALIDATION, 'edits/edit-reads.test.ts', 'edits/edit-reads.test.ts'),
  listPieceEditHistory: row('edits/edit-history.test.ts', 'edits/edit-history.test.ts', 'edits/edit-history.test.ts', 'edits/edit-history.test.ts'),
  ownerAgreeEdit: row('edits/owner-agree-edit.test.ts', MATRIX_VALIDATION, 'edits/owner-agree-edit.test.ts'),
  applyEdit: row('edits/apply-edit.test.ts', 'edits/token-checks.test.ts', 'edits/token-checks.test.ts'),
  refuseEdit: row('edits/refuse-edit.test.ts', 'edits/refuse-edit.test.ts', 'edits/refuse-edit.test.ts', 'edits/refuse-edit.test.ts'),
  // Stock-out (EP-26)
  stockOut: row('stock/stock-out.test.ts', 'stock/stock-out.test.ts', 'stock/stock-out.test.ts', 'stock/stock-out.test.ts'),
  listStockOuts: row('stock/stock-out-reads.test.ts', 'stock/stock-out-reads.test.ts', { na: 'no business rule; a shop with no stock-outs answers an empty page (stock/stock-out-reads.test.ts)' }, 'stock/stock-out-reads.test.ts'),
  readStockOut: row('stock/stock-out-reads.test.ts', 'stock/stock-out-reads.test.ts', 'stock/stock-out-reads.test.ts', 'stock/stock-out-reads.test.ts'),
  readStockOutToday: row('stock/stock-out-reads.test.ts', { na: ok }, { na: 'no business rule; a day with no sales answers 0 pieces and 0.0000 g (stock/stock-out-reads.test.ts)' }, 'stock/stock-out-reads.test.ts'),
  listSellers: row('stock/list-sellers.test.ts', MATRIX_VALIDATION, { na: 'no business rule; an empty shop answers an empty page (stock/list-sellers.test.ts)' }, 'stock/list-sellers.test.ts'),
  // Piece sets
  createSet: row('sets/sets.test.ts', 'sets/sets.test.ts', 'sets/sets.test.ts', 'sets/sets.test.ts'),
  listSets: row('sets/sets.test.ts', 'sets/sets.test.ts', { na: 'no business rule; a shop with no sets answers an empty page, and a bad filter or cursor is a validation refusal (sets/sets.test.ts)' }, 'sets/sets.test.ts'),
  readSet: row('sets/sets.test.ts', 'sets/sets.test.ts', 'sets/sets.test.ts', 'sets/sets.test.ts'),
  addPieceToSet: row('sets/sets.test.ts', MATRIX_VALIDATION, 'sets/sets.test.ts', 'sets/sets.test.ts'),
  removePieceFromSet: row('sets/sets.test.ts', MATRIX_VALIDATION, 'sets/sets.test.ts', 'sets/sets.test.ts'),
  swapSetPiece: row('sets/sets.test.ts', MATRIX_VALIDATION, 'sets/sets.test.ts', 'sets/sets.test.ts'),
  sellSet: row('sets/sell-set.test.ts', 'sets/sell-set.test.ts', 'sets/sell-set.test.ts', 'sets/sets.test.ts'),
  // Scrap requests (EP-27)
  requestScrap: row('scrap/request-scrap.test.ts', MATRIX_VALIDATION, 'scrap/request-scrap.test.ts', 'scrap/request-scrap.test.ts'),
  readScrapRequest: row('scrap/scrap-reads.test.ts', MATRIX_VALIDATION, 'scrap/scrap-reads.test.ts', 'scrap/scrap-reads.test.ts'),
  listPendingScrapRequests: row('scrap/scrap-reads.test.ts', { na: ok }, { na: 'no business rule; no pending request answers an empty page (scrap/scrap-reads.test.ts)' }, 'scrap/scrap-reads.test.ts'),
  ownerScrap: row('scrap/owner-scrap.test.ts', MATRIX_VALIDATION, 'scrap/owner-scrap.test.ts', 'scrap/owner-scrap.test.ts'),
  ownerDeclineScrap: row('scrap/decline-scrap.test.ts', MATRIX_VALIDATION, 'scrap/decline-scrap.test.ts', 'scrap/decline-scrap.test.ts'),
  listAgedPieces: row('scrap/aged-pieces.test.ts', { na: ok }, { na: 'no business rule; an empty threshold or no old piece answers an empty page (scrap/aged-pieces.test.ts)' }, 'scrap/aged-pieces.test.ts'),
  // On approval
  createApproval: row('approvals/create-approval.test.ts', 'approvals/create-approval.test.ts', 'approvals/create-approval.test.ts'),
  listApprovals: row('approvals/read-and-list.test.ts', 'approvals/read-and-list.test.ts', { na: 'no business rule; a filter that matches nothing answers an empty page (approvals/read-and-list.test.ts)' }),
  readApproval: row('approvals/read-and-list.test.ts', MATRIX_VALIDATION, 'approvals/read-and-list.test.ts'),
  returnApprovalPiece: row('approvals/return-approval-piece.test.ts', 'approvals/return-approval-piece.test.ts', 'approvals/return-approval-piece.test.ts'),
  ownerDecideApprovalReturn: row('approvals/owner-decision.test.ts', MATRIX_VALIDATION, 'approvals/owner-decision.test.ts', 'approvals/owner-decision.test.ts'),
  // Touch estimates
  createEstimate: row('estimates/create-estimate.test.ts', 'estimates/create-estimate.test.ts', 'estimates/create-estimate.test.ts', 'estimates/create-estimate.test.ts'),
  approveEstimate: row('estimates/approve-estimate.test.ts', MATRIX_VALIDATION, 'estimates/approve-estimate.test.ts', 'estimates/approve-estimate.test.ts'),
  listEstimates: row('estimates/list-read-estimate.test.ts', MATRIX_VALIDATION, { na: 'no business rule; a filter that matches nothing answers an empty page (estimates/list-read-estimate.test.ts)' }, 'estimates/list-read-estimate.test.ts'),
  readEstimate: row('estimates/list-read-estimate.test.ts', MATRIX_VALIDATION, 'estimates/list-read-estimate.test.ts', 'estimates/list-read-estimate.test.ts'),
  // Reference data and designs (EP-15)
  listReference: row('reference/list-reference.test.ts', 'reference/list-reference.test.ts', { na: 'no business rule; a karigar gets only own-job entries, not a refusal (reference/list-reference.test.ts)' }),
  reserveTagNumber: row('reference/reserve-tag-number.test.ts', { na: ok }, { na: 'no business rule; every call gets a new number, a karigar refusal is the permission column (reference/reserve-tag-number.test.ts)' }, 'reference/reserve-tag-number.test.ts'),
  checkHuid: row('reference/reference-checks.test.ts', 'reference/reference-checks.test.ts', 'reference/reference-checks.test.ts', 'reference/reference-checks.test.ts'),
  createReferenceEntry: row('reference/list-admin.test.ts', 'reference/list-admin.test.ts', 'reference/list-admin.test.ts', 'reference/list-admin.test.ts'),
  updateReferenceEntry: row('reference/list-admin.test.ts', 'reference/list-admin.test.ts', 'reference/list-admin.test.ts', 'reference/list-admin.test.ts'),
  listSubTypes: row('reference/sub-types.test.ts', { na: ok }, { na: 'no business rule; an unknown category answers an empty list (reference/sub-types.test.ts)' }),
  createSubType: row('reference/sub-types.test.ts', 'reference/sub-types.test.ts', 'reference/sub-types.test.ts', 'reference/sub-types.test.ts'),
  updateSubType: row('reference/sub-types.test.ts', 'reference/sub-types.test.ts', 'reference/sub-types.test.ts', 'reference/sub-types.test.ts'),
  createDesign: row('designs/design-master.test.ts', 'designs/design-master.test.ts', 'designs/design-master.test.ts', 'designs/design-master.test.ts'),
  updateDesign: row('designs/design-master.test.ts', 'designs/design-master.test.ts', 'designs/design-master.test.ts', 'designs/design-master.test.ts'),
  setPieceDesign: row('designs/design-master.test.ts', MATRIX_VALIDATION, 'designs/design-master.test.ts', 'designs/design-master.test.ts'),
  readDesign: row('designs/sold-out.test.ts', MATRIX_VALIDATION, 'designs/sold-out.test.ts', 'designs/sold-out.test.ts'),
  listDesigns: row('designs/sold-out.test.ts', MATRIX_VALIDATION, { na: 'no business rule; filters that match nothing answer an empty page (designs/sold-out.test.ts)' }, 'designs/sold-out.test.ts'),
  countSoldOutDesigns: row('designs/sold-out.test.ts', { na: ok }, { na: 'no business rule; a karigar refusal is the permission column (designs/sold-out.test.ts)' }, 'designs/sold-out.test.ts'),
  // Metal pool
  readPoolBalance: row('pool/pool-reads.test.ts', { na: ok }, { na: 'no business rule; a karigar refusal is the permission column (pool/pool-reads.test.ts)' }, 'pool/pool-reads.test.ts'),
  listPoolEntries: row('pool/pool-reads.test.ts', 'pool/pool-reads.test.ts', 'pool/pool-reads.test.ts', 'pool/pool-reads.test.ts'),
  createOpeningEntry: row('pool/opening-entry.test.ts', 'pool/opening-entry.test.ts', 'pool/opening-entry.test.ts', 'pool/opening-entry.test.ts'),
  createReturnEntry: row('pool/return-entry.test.ts', 'pool/return-entry.test.ts', 'pool/return-entry.test.ts', 'pool/return-entry.test.ts'),
  createAdjustmentEntry: row('pool/adjustment-entry.test.ts', 'pool/adjustment-entry.test.ts', 'pool/adjustment-entry.test.ts', 'pool/adjustment-entry.test.ts'),
  // Decisions home (EP-32)
  readOwnerQueue: row('decisions/decisions-live.test.ts', { na: ok }, { na: 'no business rule; an empty shop answers no cards (decisions/decisions-live.test.ts)' }, 'decisions/owner-only.test.ts'),
  readWentThroughToday: row('decisions/went-through.test.ts', { na: ok }, { na: 'no business rule; a quiet day answers zeros (decisions/went-through.test.ts)' }, 'decisions/owner-only.test.ts'),
  readGoldLocations: row('decisions/gold-locations.test.ts', { na: ok }, { na: 'no business rule; an empty shop answers 0.0000 g in every place (decisions/gold-locations.test.ts)' }, 'decisions/owner-only.test.ts'),
  listKarigarsWorstFirst: row('decisions/karigars-worst-first.test.ts', { na: ok }, { na: 'no business rule; no measured karigar answers empty groups (decisions/karigars-worst-first.test.ts)' }, 'decisions/owner-only.test.ts'),
  readAgeingAlert: row('decisions/ageing.test.ts', { na: ok }, { na: 'no business rule; nothing ageing answers no alert (decisions/ageing.test.ts)' }, 'decisions/owner-only.test.ts'),
  readCustodySummary: row('pool/custody.test.ts', { na: ok }, { na: 'no business rule; a staff or karigar refusal is the permission column (pool/custody.test.ts)' }, 'pool/custody.test.ts'),
  readGoldWithKarigar: row('pool/custody.test.ts', 'pool/custody.test.ts', 'pool/custody.test.ts', 'pool/custody.test.ts'),
  // Scale registry
  listScales: row('scales/list-scales.test.ts', 'scales/list-scales.test.ts', { na: 'no business rule; retired scales are filtered, not refused (scales/list-scales.test.ts)' }),
  readMyLastScale: row('scales/last-scale.test.ts', { na: ok }, { na: 'no business rule; an ended session, an expired one or a retired scale answers scaleId: null (scales/last-scale.test.ts)' }),
  createScale: row('scales/create-scale.test.ts', 'scales/create-scale.test.ts', { na: 'no business rule beyond validation; a repeated key answers the first result (scales/create-scale.test.ts)' }, 'scales/scale-owner-only.test.ts'),
  updateScale: row('scales/update-scale.test.ts', 'scales/update-scale.test.ts', 'scales/update-scale.test.ts', 'scales/scale-owner-only.test.ts'),
  updateScaleStatus: row('scales/update-scale-status.test.ts', 'scales/update-scale-status.test.ts', 'scales/update-scale-status.test.ts', 'scales/scale-owner-only.test.ts'),
  updateScaleAssignment: row('scales/update-scale-assignment.test.ts', 'scales/update-scale-assignment.test.ts', 'scales/update-scale-assignment.test.ts', 'scales/scale-owner-only.test.ts'),
  setMyLastScale: row('scales/last-scale.test.ts', 'scales/last-scale.test.ts', 'scales/last-scale.test.ts'),
  computeCeiling: row('scales/compute-ceiling.test.ts', 'scales/compute-ceiling.test.ts', 'scales/compute-ceiling.test.ts'),
  // Settings and audit
  readSettings: row('settings/read-settings.test.ts', { na: ok }, { na: 'no business rule; a karigar refusal is the permission column (settings/read-settings.test.ts)' }, 'settings/read-settings.test.ts'),
  setSetting: row('settings/set-setting.test.ts', 'settings/set-setting.test.ts', 'settings/set-setting.test.ts', 'settings/set-setting.test.ts'),
  listSettingChanges: row('settings/list-setting-changes.test.ts', 'settings/list-setting-changes.test.ts', 'settings/list-setting-changes.test.ts', 'settings/list-setting-changes.test.ts'),
  listAuditEntries: row('audit/audit-log-reads.test.ts', 'audit/audit-log-reads.test.ts', 'audit/audit-log-reads.test.ts'),
  readAuditEntry: row('audit/audit-log-reads.test.ts', MATRIX_VALIDATION, 'audit/audit-log-reads.test.ts'),
  // Live
  subscribeLiveChannel: row('live/channels.test.ts', 'live/channels.test.ts', 'live/channels.test.ts'),
  unsubscribeLiveChannel: row('live/channels.test.ts', MATRIX_VALIDATION, 'live/channels.test.ts'),
  joinParcelPresence: row('live/presence.test.ts', MATRIX_VALIDATION, 'live/presence.test.ts'),
  leaveParcelPresence: row('live/presence.test.ts', MATRIX_VALIDATION, 'live/presence.test.ts'),
  readRailBadges: row('live/rail-badges.test.ts', { na: ok }, { na: 'no business rule; a karigar refusal is the permission column (live/rail-badges.test.ts)' }),
  // Notifications (EP-11)
  listMyNotifications: row('notifications/notification-list.test.ts', 'notifications/notification-list.test.ts', { na: 'no business rule: the list is always the caller\'s own notices (notifications/notification-list.test.ts)' }),
  markNotificationRead: row('notifications/notification-list.test.ts', MATRIX_VALIDATION, 'notifications/notification-list.test.ts'),
  readNotificationDelivery: row('notifications/notification-list.test.ts', MATRIX_VALIDATION, 'notifications/notification-list.test.ts', 'notifications/notification-list.test.ts'),
  // WhatsApp (EP-12)
  createWhatsAppTemplate: row('whatsapp/templates.test.ts', 'whatsapp/templates.test.ts', 'whatsapp/templates.test.ts', 'whatsapp/templates.test.ts'),
  listWhatsAppTemplates: row('whatsapp/templates.test.ts', MATRIX_VALIDATION, { na: 'no business rule: the list is the shop\'s own templates (whatsapp/templates.test.ts)' }, 'whatsapp/templates.test.ts'),
  readWhatsAppMessageStatus: row('whatsapp/message-status.test.ts', MATRIX_VALIDATION, 'whatsapp/message-status.test.ts', 'whatsapp/message-status.test.ts'),
  // Wishes (EP-33)
  listWishesQueue: row('wishes/wishes-queue.test.ts', MATRIX_VALIDATION, { na: 'a read with no input and no business rule: an empty day answers count 0 (wishes/wishes-queue.test.ts)' }, 'wishes/wishes-queue.test.ts'),
  sendWishes: row('wishes/send-wishes.test.ts', 'wishes/send-wishes.test.ts', 'wishes/send-wishes.test.ts', 'wishes/send-wishes.test.ts'),
  readWishSetup: row('wishes/wish-senders.test.ts', MATRIX_VALIDATION, { na: 'a read with no input and no business rule: a shop with no sender numbers answers an empty list (wishes/wish-senders.test.ts)' }, 'wishes/wish-senders.test.ts'),
  updateWishSenders: row('wishes/wish-senders.test.ts', 'wishes/wish-senders.test.ts', 'wishes/wish-senders.test.ts', 'wishes/wish-senders.test.ts'),
  updateWishTemplate: row('wishes/wish-templates.test.ts', MATRIX_VALIDATION, 'wishes/wish-templates.test.ts', 'wishes/wish-templates.test.ts'),
  readWishPreview: row('wishes/wish-preview.test.ts', 'wishes/wish-preview.test.ts', 'wishes/wish-preview.test.ts', 'wishes/wish-preview.test.ts'),
  listSentWishes: row('wishes/sent-wishes.test.ts', MATRIX_VALIDATION, { na: 'a read with no input and no business rule: a day with no wishes answers todayCount 0 (wishes/sent-wishes.test.ts)' }, 'wishes/sent-wishes.test.ts'),
  // Broadcasts (EP-34): the audience count, the fixed templates, the piece picker, drafts and the preview.
  countAudience: row('broadcast/audience.test.ts', 'broadcast/audience.test.ts', { na: 'a read with no business rule: an audience outside the stored groups is the validation refusal (broadcast/audience.test.ts)' }, 'broadcast/audience.test.ts'),
  listBroadcastTemplates: row('broadcast/templates.test.ts', { na: ok }, { na: 'a read with no input and no business rule: a template that is not approved is listed as not selectable, not refused (broadcast/templates.test.ts)' }, 'broadcast/templates.test.ts'),
  listShareablePieces: row('broadcast/drafts.test.ts', 'broadcast/drafts.test.ts', { na: 'a list with no business rule: a piece that is not in stock is left out, not refused (broadcast/drafts.test.ts)' }, 'broadcast/drafts.test.ts'),
  createBroadcastDraft: row('broadcast/drafts.test.ts', MATRIX_VALIDATION, 'broadcast/drafts.test.ts', 'broadcast/drafts.test.ts'),
  updateBroadcastDraft: row('broadcast/drafts.test.ts', MATRIX_VALIDATION, 'broadcast/drafts.test.ts', 'broadcast/drafts.test.ts'),
  readBroadcastDraft: row('broadcast/drafts.test.ts', MATRIX_VALIDATION, 'broadcast/drafts.test.ts', 'broadcast/drafts.test.ts'),
  readLatestBroadcast: row('broadcast/latest-broadcast.test.ts', { na: ok }, { na: 'a read with no input and no business rule: with no broadcast it answers id null (broadcast/latest-broadcast.test.ts)' }),
  readBroadcastPreview: row('broadcast/preview.test.ts', MATRIX_VALIDATION, 'broadcast/preview.test.ts', 'broadcast/preview.test.ts'),
  sendBroadcast: row('broadcast/send-broadcast.test.ts', MATRIX_VALIDATION, 'broadcast/send-broadcast.test.ts', 'broadcast/send-broadcast.test.ts'),
  scheduleBroadcast: row('broadcast/schedule-broadcast.test.ts', 'broadcast/schedule-broadcast.test.ts', 'broadcast/schedule-broadcast.test.ts', MATRIX_PERMISSION),
  cancelScheduledBroadcast: row('broadcast/schedule-broadcast.test.ts', MATRIX_VALIDATION, 'broadcast/schedule-broadcast.test.ts', MATRIX_PERMISSION),
  readBroadcastStatus: row('broadcast/broadcast-status.test.ts', MATRIX_VALIDATION, 'broadcast/broadcast-status.test.ts', 'broadcast/broadcast-status.test.ts'),
  createBroadcastFromAgeingAlert: row('broadcast/ageing-broadcast.test.ts', { na: ok }, 'broadcast/ageing-broadcast.test.ts', 'broadcast/ageing-broadcast.test.ts'),
  // Showcases (EP-34-S12, S13): the draft, its read, the send to one person or an audience and the opted-in picker.
  createShowcaseDraft: row('broadcast/showcase.test.ts', MATRIX_VALIDATION, 'broadcast/showcase.test.ts', 'broadcast/showcase.test.ts'),
  updateShowcaseDraft: row('broadcast/showcase.test.ts', MATRIX_VALIDATION, 'broadcast/showcase.test.ts', 'broadcast/showcase.test.ts'),
  readShowcaseDraft: row('broadcast/showcase.test.ts', MATRIX_VALIDATION, 'broadcast/showcase.test.ts', 'broadcast/showcase.test.ts'),
  sendShowcase: row('broadcast/showcase.test.ts', MATRIX_VALIDATION, 'broadcast/showcase.test.ts', 'broadcast/showcase.test.ts'),
  // The public showcase link (EP-34-S14a): make it, revoke it.
  createShowcaseLink: row('broadcast/showcase-link.test.ts', MATRIX_VALIDATION, 'broadcast/showcase-link.test.ts', 'broadcast/showcase-link.test.ts'),
  revokeShowcaseLink: row('broadcast/showcase-link.test.ts', MATRIX_VALIDATION, 'broadcast/showcase-link.test.ts', 'broadcast/showcase-link.test.ts'),
  listOptedInCustomers: row('broadcast/showcase.test.ts', 'broadcast/showcase.test.ts', { na: 'a list with no business rule: a customer who is not opted in is left out, not refused (broadcast/showcase.test.ts)' }, 'broadcast/showcase.test.ts'),
  // Client telemetry (EP-37)
  createClientErrorReport: row('observability/client-reports.test.ts', MATRIX_VALIDATION, 'observability/client-reports.test.ts'),
  createClientTiming: row('observability/client-timings.test.ts', 'observability/client-timings.test.ts', 'observability/client-timings.test.ts'),
  // Sign-in
  signIn: row('auth/sign-in.test.ts', 'auth/sign-in.test.ts', 'auth/lockout.test.ts', AUTH_PERMISSION),
  readCurrentSession: row('auth/current-session.test.ts', { na: ok }, 'auth/current-session.test.ts', AUTH_PERMISSION),
  signOut: row('auth/current-session.test.ts', { na: ok }, 'auth/current-session.test.ts', AUTH_PERMISSION),
  requestPasswordReset: row('auth/password-reset.test.ts', 'auth/password-reset.test.ts', 'auth/rate-limits.test.ts', AUTH_PERMISSION),
  checkPasswordLink: row('auth/activation.test.ts', MATRIX_VALIDATION, 'auth/activation.test.ts', AUTH_PERMISSION),
  activateAccount: row('auth/activation.test.ts', 'auth/activation.test.ts', 'auth/activation.test.ts', AUTH_PERMISSION),
  resetPassword: row('auth/password-reset.test.ts', MATRIX_VALIDATION, 'auth/password-reset.test.ts', AUTH_PERMISSION),
  createFirstOwner: row('auth/first-owner.test.ts', 'auth/first-owner.test.ts', 'auth/first-owner.test.ts', AUTH_PERMISSION),
};
/** What a file must show for the column it is cited in. */
const SIGNAL: Record<keyof Row, RegExp> = {
  success: /status\)?\.?toBe\(200\)|status: 200|\.ok\b|ok: true|toBe\(200\)/,
  validation: /validation|\b400\b/,
  refusal: /unauthenticated|not_found|conflict|rule_refused|rate_limited|\b40[0-9]\b|\b429\b|expired|locked|refus/i,
  permission: /forbidden|\b403\b/,
};
const COLUMNS = Object.keys(SIGNAL) as Array<keyof Row>;
const OPERATIONS = [...Object.keys(contract), ...Object.keys(authContract)];
const read = (path: string): string | null =>
  existsSync(new URL(path, ROOT)) ? readFileSync(new URL(path, ROOT), 'utf8') : null;
it('lists every operation of the production and sign-in contracts, and nothing else', () => {
  expect(OPERATIONS.filter((op) => !Object.hasOwn(MANIFEST, op)).sort(), 'operations with no manifest row').toEqual([]);
  expect(Object.keys(MANIFEST).filter((op) => !OPERATIONS.includes(op)).sort(), 'rows for unknown operations').toEqual([]);
});
it('gives every n/a cell a reason', () => {
  for (const [op, row] of Object.entries(MANIFEST)) {
    for (const column of COLUMNS) {
      const cell = row[column];
      if (typeof cell !== 'string') expect(cell.na.trim().length, `${op} ${column}`).toBeGreaterThan(10);
    }
  }
});
it.each(Object.entries(MANIFEST))('%s: every cited test file exists, names it and shows the column', (op, row) => {
  for (const column of COLUMNS) {
    const cell = row[column];
    if (typeof cell !== 'string') continue;
    const text = read(cell);
    expect(text, `${op} ${column}: ${cell} does not exist`).not.toBeNull();
    if (!GENERIC.includes(cell)) {
      expect(new RegExp(`\\b${op}\\b`).test(text ?? ''), `${op} ${column}: ${cell} never names ${op}`).toBe(true);
    }
    expect(SIGNAL[column].test(text ?? ''), `${op} ${column}: ${cell} shows no ${column} case`).toBe(true);
  }
});
it('cites the generic files only for the column they cover', () => {
  for (const [op, row] of Object.entries(MANIFEST)) {
    for (const column of COLUMNS) {
      const cell = row[column];
      if (cell === MATRIX_VALIDATION) expect(column, op).toBe('validation');
      if (cell === MATRIX_PERMISSION) expect(column, op).toBe('permission');
    }
  }
});
