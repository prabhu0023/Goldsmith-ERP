/**
 * Which operations change state and the audit kinds each writes (EP-06-S2 AC4, S7 AC6). A read
 * or list operation maps to null; every other operation lists its kinds, the always-written one
 * first. The api wraps each non-null operation so it cannot commit without one of these entries.
 *
 * Adding an operation to `contract` or `authContract` without an entry here fails
 * `npm run typecheck` with "Property '<name>' is missing", and the guard test
 * (packages/api/test/audit/every-operation-audits.test.ts) fails until the operation has a case.
 */
import { z } from 'zod';
import { AUDIT_ACTIONS, AUDIT_ACTOR_ROLES, AUDIT_GROUP_IDS, type AuditAction } from '../domain/audit-log.js';
import type { AuthOperationName } from './auth-contract.js';
import type { OperationName } from './contract.js';
import { pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
/**
 * One entry as the security log lists it (EP-06-S9). `at` is UTC ISO, `atLocal` shop time with
 * its offset; `ref` is the reference column (the tag, batch, job or run code, or the id of the
 * entry a correction corrects). `tokenUsed` says a token authorised the change, never which.
 * Entries written before EP-06 may have no entity or summary.
 */
const auditEntryItem = z.object({
  id: z.string(),
  at: z.string(),
  atLocal: z.string(),
  kind: z.enum(AUDIT_ACTIONS),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  ref: z.string().nullable(),
  actorId: z.string().nullable(),
  actorName: z.string(),
  actorRole: z.enum(AUDIT_ACTOR_ROLES),
  summary: z.string().nullable(),
  tokenUsed: z.boolean(),
});
const auditValues = z.record(z.string(), z.unknown()).nullable();
/**
 * The owner's security log (EP-06-S9 to S12): newest first by cursor, filtered on the server by
 * group, entity (its code or the reference), actor and shop dates (`from` and `to` inclusive).
 * There is no operation that changes or removes an entry (S1 AC3).
 */
export const auditOperations = {
  listAuditEntries: defineOperation({
    name: 'listAuditEntries',
    kind: 'list',
    input: z.object({
      ...pageInput,
      group: z.enum(AUDIT_GROUP_IDS).optional(),
      entity: z.string().trim().min(1).max(64).optional(),
      actorId: z.uuid().optional(),
      actorRole: z.enum(AUDIT_ACTOR_ROLES).optional(),
      from: z.iso.date().optional(),
      to: z.iso.date().optional(),
    }),
    result: pageResult(auditEntryItem),
    errors: ERROR_CODES,
  }),
  readAuditEntry: defineOperation({
    name: 'readAuditEntry',
    kind: 'read',
    input: z.object({ id: z.string().trim().min(1) }),
    result: z.object({
      ok: z.literal(true),
      entry: auditEntryItem.extend({
        before: auditValues,
        after: auditValues,
        reason: z.string().nullable(),
        detail: z.string().nullable(),
        tokenReference: z.string().nullable(),
        /** The earlier entry this one corrects, when its reference is an entry of the same shop. */
        corrects: z.object({ id: z.string(), kind: z.enum(AUDIT_ACTIONS), at: z.string() }).nullable(),
      }),
    }),
    errors: ERROR_CODES,
  }),
} as const;

export const OPERATION_AUDIT_KINDS = {
  markLeadLost: ['lead_lost'],
  // Leads (EP-28): a photo attached on create writes its own file_attached entry (EP-09).
  createLead: ['lead_created', 'file_attached'],
  listLeads: null,
  readLead: null,
  startWorkingLead: ['lead_work_started'],
  readLateLeads: null,
  // EP-30: reading a lead's routes and matches writes nothing.
  readLeadRouting: null,
  listLeadLineMatches: null,
  // EP-30-S9: a link and an unlink each write one line entry (the make route is on createOrderCopyAndJob).
  linkLeadLineToStock: ['line_linked_stock'],
  unlinkLeadLine: ['line_unlinked'],
  // EP-29: keeping a lead and closing it as not an order.
  confirmLead: ['lead_confirmed'],
  markLeadNotAnOrder: ['lead_not_an_order'],
  listJobRuns: null,
  retryJobRun: ['job_run_retried'],
  createUser: ['user_added', 'activation_link_sent'],
  resendActivation: ['activation_link_sent'],
  updateUserProfile: ['user_edited'],
  updateUserRole: ['role_changed', 'sessions_ended'],
  setUserQc: ['user_edited'],
  setUserTeams: ['user_edited'],
  deactivateUser: ['user_deactivated', 'sessions_ended'],
  reactivateUser: ['user_reactivated'],
  unlockUser: ['account_unlocked'],
  linkKarigar: ['karigar_linked'],
  onboardKarigar: ['karigar_onboarded'],
  updateKarigarDetails: ['karigar_edited', 'user_edited'],
  updateKarigarWastage: ['karigar_wastage_changed'],
  updateKarigarStatus: ['karigar_deactivated', 'karigar_reactivated', 'user_deactivated', 'sessions_ended'],
  linkKarigarAccount: ['karigar_linked', 'user_added', 'activation_link_sent'],
  listKarigars: null,
  listKarigarPicker: null,
  readKarigarScorecard: null,
  readMyKarigarProfile: null,
  listUsers: null,
  createCustomer: ['customer_added'],
  updateCustomer: ['customer_edited'],
  listCustomers: null,
  readCustomer: null,
  readCustomerTerms: null,
  setCustomerTerms: ['customer_terms_changed'],
  findCustomerByPhone: null,
  recordConsent: ['customer_consent_recorded', 'customer_opted_out'],
  listConsentHistory: null,
  eraseCustomer: ['customer_erased'],
  createDeletionRequest: ['deletion_request_recorded'],
  listDeletionRequests: null,
  decideDeletionRequest: ['deletion_request_approved', 'deletion_request_refused'],
  readAccessReview: null,
  recordAccessReview: ['access_review_done'],
  listMyJobs: null,
  readMyJob: null,
  readPiece: null,
  listPieces: null,
  readStockTotals: null,
  // Edit proposals (EP-25-S14): propose, agree, apply and refuse write one entry each; the reads write none.
  proposeEdit: ['edit_proposed'],
  ownerAgreeEdit: ['edit_token_sent'],
  applyEdit: ['edit_applied'],
  listEditProposals: null,
  readEditProposal: null,
  listPieceEditHistory: null,
  refuseEdit: ['edit_refused'],
  // EP-26: one stock_out entry for the sale, plus one piece_state_changed per piece (EP-22) and one
  // edit_voided per open edit proposal on a piece sold (EP-25-S11, EP-26-S8).
  stockOut: ['stock_out', 'piece_state_changed', 'edit_voided', 'lead_sold_from_stock', 'approval_piece_sold', 'approval_closed', 'estimate_sold'],
  // On approval: a memo writes approval_created and one piece_state_changed per piece; a return writes its own
  // entry (or the mismatch one), the piece's move back and approval_closed when it settles the last line; the
  // owner's decision writes its entry, the move back on accept and approval_closed when it settles the last line.
  createApproval: ['approval_created', 'piece_state_changed'],
  listApprovals: null,
  readApproval: null,
  returnApprovalPiece: ['approval_piece_returned', 'approval_return_mismatch', 'approval_closed', 'piece_state_changed'],
  ownerDecideApprovalReturn: ['approval_return_decided', 'approval_closed', 'piece_state_changed'],
  // Touch estimates: a create and an approval write one entry each; the sale of an estimate is a stockOut that also writes estimate_sold.
  createEstimate: ['estimate_created'],
  approveEstimate: ['estimate_approved'],
  listEstimates: null,
  readEstimate: null,
  // EP-27: a request writes its own entry plus the piece's move to with_owner (EP-22); the reads write none.
  requestScrap: ['scrap_requested', 'piece_state_changed'],
  readScrapRequest: null,
  listPendingScrapRequests: null,
  // EP-27: scrapping writes its own entry, the piece's move (EP-22) and one edit_voided per open edit it voids; a decline writes its entry and the move back.
  ownerScrap: ['scrap_marked', 'piece_state_changed', 'edit_voided'],
  ownerDeclineScrap: ['scrap_declined', 'piece_state_changed'],
  listAgedPieces: null,
  listSellers: null,
  listStockOuts: null,
  readStockOut: null,
  readStockOutToday: null,
  // Piece sets: a create, an add, a remove and a swap write one set entry each; a sale writes set_sold
  // beside everything stockOut writes. Adding a piece already in the set writes none.
  createSet: ['set_created'],
  listSets: null,
  readSet: null,
  addPieceToSet: ['set_piece_added'],
  removePieceFromSet: ['set_piece_removed'],
  swapSetPiece: ['set_piece_swapped'],
  sellSet: ['set_sold', 'stock_out', 'piece_state_changed', 'edit_voided', 'lead_sold_from_stock', 'approval_piece_sold', 'approval_closed', 'estimate_sold'],
  readPoolBalance: null,
  listPoolEntries: null,
  createOpeningEntry: ['pool_opening_recorded'],
  createReturnEntry: ['pool_return_recorded'],
  createAdjustmentEntry: ['pool_adjusted'],
  readCustodySummary: null,
  readGoldWithKarigar: null,
  listScales: null,
  // EP-14: register and edit write one entry each; a retire or a reactivation writes its own kind. A save of the stored values writes none.
  createScale: ['scale_added'],
  updateScale: ['scale_edited'],
  updateScaleStatus: ['scale_retired', 'scale_reactivated'],
  updateScaleAssignment: ['scale_assigned'],
  readMyLastScale: null,
  setMyLastScale: null,
  computeCeiling: null,
  readSettings: null,
  setSetting: ['setting_changed'],
  listSettingChanges: null,
  listAuditEntries: null,
  readAuditEntry: null,
  readFileLinks: null,
  createAttachment: ['file_attached'],
  deleteAttachment: ['file_detached'],
  listAttachments: null,
  // The live channel (EP-07): exempt with a reason in AUDIT_EXEMPT_OPERATIONS; readRailBadges reads.
  subscribeLiveChannel: null,
  unsubscribeLiveChannel: null,
  joinParcelPresence: null,
  leaveParcelPresence: null,
  readRailBadges: null,
  // Reference data (EP-15): reserveTagNumber is exempt with a reason in AUDIT_EXEMPT_OPERATIONS.
  listReference: null,
  listSubTypes: null,
  reserveTagNumber: null,
  checkHuid: null,
  createReferenceEntry: ['reference_entry_added'],
  createSubType: ['reference_entry_added'],
  updateSubType: ['reference_entry_renamed', 'reference_entry_reordered', 'reference_entry_retired', 'reference_entry_reactivated'],
  updateReferenceEntry: ['reference_entry_renamed', 'reference_entry_reordered', 'reference_entry_retired', 'reference_entry_reactivated'],
  createDesign: ['design_added'],
  updateDesign: ['design_edited', 'design_retired'],
  setPieceDesign: ['piece_design_set'],
  readDesign: null,
  listDesigns: null,
  countSoldOutDesigns: null,
  // Notifications (EP-11): not audited (epic section 13); marking read is exempt with a reason.
  listMyNotifications: null,
  markNotificationRead: null,
  readNotificationDelivery: null,
  // WhatsApp (EP-12-S2): a status change from the provider is audited by the webhook job.
  createWhatsAppTemplate: ['whatsapp_template_registered'],
  listWhatsAppTemplates: null,
  readWhatsAppMessageStatus: null,
  // Wishes (EP-33-S13): each queued wish writes wish_sent, a failed wish queued again wish_resent;
  // a send that queues nothing writes nothing.
  listWishesQueue: null,
  sendWishes: ['wish_sent', 'wish_resent'],
  readWishSetup: null,
  readWishPreview: null,
  listSentWishes: null,
  // The owner's wish senders and messages (EP-33-S13 AC3); a new message version is registered with EP-12.
  updateWishSenders: ['wish_sender_changed'],
  updateWishTemplate: ['wish_template_changed', 'whatsapp_template_registered'],
  // Broadcasts (EP-34): counts, templates, the piece picker, drafts and the preview write nothing;
  // draft edits are not audited (S5). Sends, schedules and showcases add their kinds in later stories.
  countAudience: null,
  listBroadcastTemplates: null,
  listShareablePieces: null,
  createBroadcastDraft: null,
  updateBroadcastDraft: null,
  readBroadcastDraft: null,
  readLatestBroadcast: null,
  readBroadcastPreview: null,
  // A send writes broadcast_sent; scheduling and cancelling a schedule write broadcast_scheduled (EP-34-S7, S10).
  sendBroadcast: ['broadcast_sent'],
  scheduleBroadcast: ['broadcast_scheduled'],
  cancelScheduledBroadcast: ['broadcast_scheduled'],
  readBroadcastStatus: null,
  createBroadcastFromAgeingAlert: null,
  // A showcase draft sends nothing; sending one writes showcase_sent (an audience send also writes broadcast_sent through startBroadcast) (EP-34-S12, S13).
  createShowcaseDraft: null,
  updateShowcaseDraft: null,
  readShowcaseDraft: null,
  sendShowcase: ['showcase_sent', 'broadcast_sent'],
  // A public link is made or revoked with the showcase code and link sequence only, never the token (EP-34-S14a).
  createShowcaseLink: ['showcase_link_created'],
  revokeShowcaseLink: ['showcase_link_revoked'],
  listOptedInCustomers: null,
  // Order copies and karigar jobs (EP-19-S14). A reference image attached at send writes file_attached; a send for a lead line (EP-30) also writes line_routed_make.
  createOrderCopyAndJob: ['order_copy_job_created', 'file_attached', 'line_routed_make'],
  readJob: null,
  readSuggestedGold: null,
  acceptJob: ['job_accepted'],
  startJob: ['job_started'],
  markJobReady: ['job_marked_ready'],
  readJobTracker: null,
  readOverdueJobs: null,
  cancelJob: ['job_cancelled'],
  readJobSettlement: null,
  readReorderDraft: null,
  // Karigar portal (EP-20). A hand-over writes job_handed_over and parcel_created, or after a
  // send-back (S7) parcel_reset_after_send_back.
  handOver: ['job_handed_over', 'parcel_created', 'parcel_reset_after_send_back'],
  readMyBench: null,
  // Parcel intake (EP-21-S14). An arrival on a handed-over parcel writes parcel_arrival_recorded,
  // one with no job parcel_created_without_job.
  recordParcelArrival: ['parcel_arrival_recorded', 'parcel_created_without_job'],
  addParcelWeighings: ['parcel_weighing_added'],
  removeParcelWeighing: ['parcel_weighing_removed'],
  // A late tag weight can stop the parcel through the exact-match gate (EP-23-S15).
  recordParcelTagWeight: ['parcel_tag_weight_recorded', 'parcel_stopped', 'piece_state_changed'],
  listParcels: null,
  readParcel: null,
  // A tag save writes tag_saved (and file_attached per photo); a re-tag writes tag_saved, or
  // tag_rechecked for the owner's re-check on a stopped parcel, plus its photo changes. A check
  // already stored answers success with no entry (S8 AC5). A save that leaves the parcel
  // mismatched stops it (EP-23-S7: parcel_stopped and one piece_state_changed per piece moved);
  // a re-check that now matches reopens it (piece_state_changed only).
  saveTag: ['tag_saved', 'file_attached', 'parcel_stopped', 'piece_state_changed'],
  updateTag: ['tag_saved', 'tag_rechecked', 'file_attached', 'file_detached', 'parcel_stopped', 'piece_state_changed'],
  qcTick: ['qc_checked'],
  sendTagBack: ['tag_sent_back'],
  updateJobNote: ['job_note_updated'],
  raiseProblem: ['problem_raised', 'piece_state_changed'],
  // A clear writes problem_cleared, plus piece_state_changed when the last problem on a piece goes
  // (or a parcel reopens with pieces back from the owner). A cleared problem cleared again: none.
  clearProblem: ['problem_cleared', 'piece_state_changed'],
  listOpenProblems: null,
  readProblemsOn: null,
  readOwnerQueue: null,
  readWentThroughToday: null,
  readGoldLocations: null,
  listKarigarsWorstFirst: null,
  readAgeingAlert: null,
  // Staff Today home (EP-31): reads, not audited.
  readTodayCards: null,
  readShowcaseFigures: null,
  listWishesDueToday: null,
  findPieceByTerm: null,
  // Exact-match gate (EP-23).
  readParcelVerdict: null,
  // A release writes one piece_state_changed per piece, parcel_last_digit for a last-digit gap and
  // job_settled when the parcel has a job (S4, S5, S8; an exact release has no parcel-level entry,
  // user answer A). The owner's three ways out: send-back (pieces back to draft), re-check (the
  // one tag back to draft, entity the tag) and accept-loss (the release effects as well).
  releaseParcel: ['piece_state_changed', 'parcel_last_digit', 'job_settled'],
  ownerSendBack: ['parcel_sent_back', 'piece_state_changed'],
  ownerRecheckTag: ['tag_recheck_requested', 'piece_state_changed'],
  ownerAcceptLoss: ['loss_accepted', 'piece_state_changed', 'job_settled'],
  readKarigarRecentGaps: null,
  // Client telemetry (EP-37): exempt with a reason in AUDIT_EXEMPT_OPERATIONS.
  createClientErrorReport: null,
  createClientTiming: null,
} as const satisfies Readonly<Record<OperationName, readonly AuditAction[] | null>>;

/**
 * Commands that write no audit entry, each with the reason. The live channel's subscriptions and
 * parcel presence (join, which is also the heartbeat, and leave) live in memory with the open
 * stream and end with it (EP-07). The remembered scale is the caller's own preference (EP-14-S9).
 * Reserve Next tag number moves only the shop's tag counter; the story says no audit entry until a
 * tag is saved (EP-15-S6).
 */
export const AUDIT_EXEMPT_OPERATIONS: Readonly<Partial<Record<OperationName, string>>> = {
  subscribeLiveChannel: 'adds a channel to the open live stream, in memory only; no stored state changes',
  unsubscribeLiveChannel: 'removes a channel from the open live stream, in memory only; no stored state changes',
  joinParcelPresence: 'records presence (join or heartbeat) in memory for the open stream; no stored state changes',
  leaveParcelPresence: 'removes in-memory presence for the open stream; no stored state changes',
  reserveTagNumber: "moves the shop's tag counter only; no shop record changes until a tag is saved (EP-15-S6)",
  markNotificationRead:
    'marks one of the caller\'s own notices read; delivery state on an operational record, not a business change (EP-11 epic section 13)',
  createBroadcastDraft: 'a draft sends nothing and is not audited; the send and the schedule are (EP-34-S5)',
  updateBroadcastDraft: 'a draft edit sends nothing and is not audited; the send and the schedule are (EP-34-S5)',
  createShowcaseDraft: 'a draft sends nothing and is not audited; the send is, as showcase_sent (EP-34-S12)',
  updateShowcaseDraft: 'a draft edit sends nothing and is not audited; the send is, as showcase_sent (EP-34-S12)',
  createBroadcastFromAgeingAlert:
    'a draft sends nothing and is not audited; the send is, as broadcast_sent with the piece ids (EP-34-S15)',
  createClientErrorReport: 'operational telemetry, not a business change (EP-37 epic section 9)',
  createClientTiming: 'operational telemetry, not a business change (EP-37 epic section 9)',
  setMyLastScale:
    "remembers the caller's own picker choice for the session; a preference, not a shop record (EP-14-S9: no audit entry)",
};
/**
 * The sign-in operations (EP-04), served by the auth router (not wrapped). A reset request for an
 * unknown phone and a sign-out of an already ended session change nothing and write nothing.
 */
export const AUTH_OPERATION_AUDIT_KINDS = {
  signIn: ['signed_in', 'sign_in_failed', 'sign_in_locked'],
  readCurrentSession: null,
  signOut: ['signed_out'],
  requestPasswordReset: ['password_reset_requested'],
  checkPasswordLink: null,
  activateAccount: ['password_set'],
  resetPassword: ['password_reset'],
  createFirstOwner: ['first_owner_created', 'activation_link_sent'],
} as const satisfies Readonly<Record<AuthOperationName, readonly AuditAction[] | null>>;

/** The operations of `M` whose entry is not null. */
export type StateChangingIn<M> = { [K in keyof M]: M[K] extends null ? never : K }[keyof M];

/** Every operation, of either contract, that must write an audit entry. */
export type StateChangingOperation =
  | StateChangingIn<typeof OPERATION_AUDIT_KINDS>
  | StateChangingIn<typeof AUTH_OPERATION_AUDIT_KINDS>;
