/**
 * The fixed permission list (EP-05-S1). The role decides what a person may do; nobody ticks
 * boxes. The server checks every operation against `OPERATION_RULES` in one place before it
 * validates input or opens a transaction; the web reads the same list to hide what a role may
 * not do. Anything without a rule is refused (deny by default).
 *
 * Adding an operation to `contract` without a rule here fails `npm run typecheck` with
 * "Property '<name>' is missing".
 */
import type { AuthOperationName } from '../contract/auth-contract.js';
import type { OperationName } from '../contract/contract.js';
import type { RoleId } from '../types/jewellery.js';

export const ROLE_IDS = ['owner', 'staff', 'karigar'] as const satisfies readonly RoleId[];

/**
 * Operations the prototype has (or mockup 11 names) that the contract does not declare yet. A
 * feature epic that ports one into the contract deletes it from here; its rule stays.
 */
export const PLANNED_OPERATIONS = [
  'releaseHold',
  'confirmDueDate',
  'addBenchPhoto',
  'clearMismatch',
  'onboardCustomer',
  'onboardStaff',
  'upsertScale',
  'setLeadTimer',
  'readReports',
] as const;

export type PermissionName = OperationName | (typeof PLANNED_OPERATIONS)[number];

export interface OperationRule {
  roles: readonly RoleId[];
  /** The sentence a refused caller gets. */
  refusal: string;
}

/** The sentence for an operation without a rule, or a rule without its own sentence. */
export const DEFAULT_REFUSAL = 'You are not allowed to do this.';

const SHOP_FLOOR = ['staff', 'owner'] as const;
const OWNER = ['owner'] as const;
const KARIGAR = ['karigar'] as const;
const KARIGAR_REFUSED = 'A karigar can only work on their own jobs.';
const KARIGAR_ONLY = 'Only a karigar can do this, on their own job.';
const USERS_REFUSED = 'Only the owner can add staff or change a role.';
const RULES_REFUSED = 'Only the owner can change the shop rules.';
const SCALES_REFUSED = 'Only the owner can change the scales.';
const JOB_RUNS_REFUSED = 'Only the owner can see and retry job runs.';
const AUDIT_REFUSED = 'Only the owner can read the security log.';
const LISTS_REFUSED = 'Only the owner can change the lists.';
const DELIVERY_REFUSED = 'Only the owner can see whether a message was delivered.';
const WHATSAPP_TEMPLATES_REFUSED = 'Only the owner can register and list WhatsApp templates.';
const POOL_LEDGER_REFUSED = 'Only the owner can read the metal pool ledger.';
const DECISIONS_REFUSED = 'Only the owner can see the Decisions screen.';

const everyone = { roles: ['staff', 'owner', 'karigar'], refusal: DEFAULT_REFUSAL } as const;
const shopFloor = { roles: SHOP_FLOOR, refusal: KARIGAR_REFUSED } as const;
const karigarOnly = { roles: KARIGAR, refusal: KARIGAR_ONLY } as const;
const ownerOnly = <const S extends string>(refusal: S) => ({ roles: OWNER, refusal }) as const;
const usersRule = ownerOnly(USERS_REFUSED);
/** Adding a karigar and changing the record or allowance (EP-16-S2); the sentence is KARIGAR_MESSAGES.ownerOnly. */
const karigarWrites = ownerOnly('Only the owner can add a karigar or change their wastage allowance.');

const karigarAccess = ownerOnly('Only the owner can give a karigar portal access.');
export const OPERATION_RULES = {
  // Staff and owner.
  createLead: shopFloor,
  confirmLead: shopFloor,
  startWorkingLead: shopFloor,
  markLeadLost: shopFloor,
  markLeadNotAnOrder: shopFloor,
  // The lead inbox and the late-leads summary (EP-28); a karigar never sees a lead.
  listLeads: shopFloor,
  readLead: shopFloor,
  readLateLeads: shopFloor,
  // Lead conversion (EP-30): the routes of a lead's lines and the stock that matches a line.
  readLeadRouting: shopFloor,
  listLeadLineMatches: shopFloor,
  releaseHold: shopFloor,
  linkLeadLineToStock: shopFloor,
  unlinkLeadLine: shopFloor,
  createOrderCopyAndJob: shopFloor,
  // The desk's job read and the gold hint (EP-19-S4, S5).
  readJob: shopFloor,
  readSuggestedGold: shopFloor,
  // The tracker, the overdue summary, cancel and the reorder draft (EP-19-S8, S10, S11, S13).
  readJobTracker: shopFloor,
  readOverdueJobs: shopFloor,
  cancelJob: shopFloor,
  readReorderDraft: shopFloor,
  // Parcel intake (EP-21): arrival, added or removed trays, the parcels-in list, one parcel, tags, re-tags,
  // the three checks and the send-back.
  recordParcelArrival: shopFloor,
  addParcelWeighings: shopFloor,
  removeParcelWeighing: shopFloor,
  // The tag weight (EP-21-S15) is entered by whoever weighs the parcel.
  recordParcelTagWeight: shopFloor,
  listParcels: shopFloor,
  readParcel: shopFloor,
  saveTag: shopFloor,
  updateTag: shopFloor,
  qcTick: shopFloor,
  sendTagBack: shopFloor,
  // Exact-match gate (EP-23).
  readParcelVerdict: shopFloor,
  releaseParcel: shopFloor,
  // Edit proposals (EP-25): propose, and read one's own proposal or a piece's edit history; the
  // handler answers not_found to staff for a proposal they did not make.
  proposeEdit: shopFloor,
  readEditProposal: shopFloor,
  listPieceEditHistory: shopFloor,
  stockOut: shopFloor,
  // On approval: the memo, its reads and the weighing of a returned piece; the owner decides a weight difference.
  createApproval: shopFloor,
  listApprovals: shopFloor,
  readApproval: shopFloor,
  returnApprovalPiece: shopFloor,
  ownerDecideApprovalReturn: ownerOnly('Only the owner can decide on a piece that came back with a different weight.'),
  // Touch estimates: any shop-floor user reaches them; the sales-team check on create and the second-person check on approve are in the handlers.
  createEstimate: shopFloor,
  approveEstimate: shopFloor,
  listEstimates: shopFloor,
  readEstimate: shopFloor,
  // A permission-checked read of one piece, for the web's live entity cache (EP-08, FU-013).
  readPiece: shopFloor,
  // Stock (EP-22-S3, S4, S10): the stock list with its counts, and the pure gold on the floor.
  listPieces: shopFloor,
  readStockTotals: shopFloor,
  // Staff Today home (EP-31): the cards, built on the server for staff and owner.
  readTodayCards: shopFloor,
  readShowcaseFigures: shopFloor,
  listWishesDueToday: shopFloor,
  findPieceByTerm: shopFloor,
  // Stock-out (EP-26-S6): the seller picker, active staff and the owner.
  listSellers: shopFloor,
  // Stock-out reads (EP-26-S4, S11, S13).
  listStockOuts: shopFloor,
  readStockOut: shopFloor,
  readStockOutToday: shopFloor,
  listKarigarPicker: shopFloor,
  // Piece sets: staff and the owner make, read, change and sell them; the set types are an owner list.
  createSet: shopFloor,
  listSets: shopFloor,
  readSet: shopFloor,
  addPieceToSet: shopFloor,
  removePieceFromSet: shopFloor,
  swapSetPiece: shopFloor,
  sellSet: shopFloor,
  requestScrap: shopFloor,
  // EP-27: the request is read by the owner or the person who asked (the handler checks which).
  readScrapRequest: shopFloor,
  listPendingScrapRequests: ownerOnly('Only the owner can see the scrap requests waiting for him.'),
  listAgedPieces: ownerOnly('Only the owner can see the pieces sitting too long.'),
  // The pool balance, for the screens that warn before gold is issued (EP-18-S10).
  readPoolBalance: shopFloor,
  // Scale registry (EP-14): picker, session memory and ceiling; the owner changes the scales
  // (S3–S8, below). upsertScale stays planned: it is the prototype's name.
  listScales: shopFloor,
  readMyLastScale: shopFloor,
  setMyLastScale: shopFloor,
  computeCeiling: shopFloor,
  // The customer master (EP-17); a karigar never sees a customer (S12). Erase is below.
  createCustomer: shopFloor,
  updateCustomer: shopFloor,
  listCustomers: shopFloor,
  readCustomer: shopFloor,
  // Customer terms (touch estimates): any shop-floor user reads; the finance team or the owner sets (checked in the handler).
  readCustomerTerms: shopFloor,
  setCustomerTerms: shopFloor,
  findCustomerByPhone: shopFloor,
  recordConsent: shopFloor,
  listConsentHistory: shopFloor,
  // Deletion requests (EP-39-S7, S8): staff and owner record and list; the owner decides (below).
  createDeletionRequest: shopFloor,
  listDeletionRequests: shopFloor,
  onboardCustomer: shopFloor,
  // Wishes (EP-33): the queue and Send now are for the shop floor; a karigar never sees a customer.
  listWishesQueue: shopFloor,
  sendWishes: shopFloor,
  readWishSetup: shopFloor,
  readWishPreview: shopFloor,
  listSentWishes: shopFloor,
  // The wish message and the wish senders are shop rules (EP-33-S7 AC3, S8 AC5).
  updateWishTemplate: ownerOnly(RULES_REFUSED),
  updateWishSenders: ownerOnly(RULES_REFUSED),
  // Broadcasts (EP-34): staff and owner; a karigar never sees a customer.
  countAudience: shopFloor,
  listBroadcastTemplates: shopFloor,
  listShareablePieces: shopFloor,
  createBroadcastDraft: shopFloor,
  updateBroadcastDraft: shopFloor,
  readBroadcastDraft: shopFloor,
  readLatestBroadcast: shopFloor,
  readBroadcastPreview: shopFloor,
  createShowcaseDraft: shopFloor,
  updateShowcaseDraft: shopFloor,
  readShowcaseDraft: shopFloor,
  sendShowcase: shopFloor,
  createShowcaseLink: shopFloor,
  revokeShowcaseLink: shopFloor,
  listOptedInCustomers: shopFloor,
  sendBroadcast: shopFloor,
  scheduleBroadcast: shopFloor,
  cancelScheduledBroadcast: shopFloor,
  readBroadcastStatus: shopFloor,
  // The ageing alert is the owner's card (EP-32-S11), so the draft made from it is too (EP-34-S15 AC4).
  createBroadcastFromAgeingAlert: ownerOnly('Only the owner can start a broadcast from the ageing alert.'),
  // A WhatsApp message's status (EP-12-S9): the handler lets staff see only their own broadcast sends.
  readWhatsAppMessageStatus: shopFloor,
  // The default sentence, as the file service answered before the matrix (EP-09 file-roles.ts).
  deleteAttachment: { roles: SHOP_FLOOR, refusal: DEFAULT_REFUSAL },
  // The live channel (EP-07): entity channels and parcel presence are for the shop floor; a
  // karigar's stream carries only their own user channel (EP-07-S6, S8 AC4).
  subscribeLiveChannel: shopFloor,
  unsubscribeLiveChannel: shopFloor,
  joinParcelPresence: shopFloor,
  leaveParcelPresence: shopFloor,
  // Rail badge counts (EP-07-S9): the karigar app has no rail.
  readRailBadges: shopFloor,
  // Reference data (EP-15): the tag counter and the HUID check are for the shop floor.
  reserveTagNumber: shopFloor,
  checkHuid: shopFloor,
  // Sub-types of a category: owner and staff read them; only the owner changes them (below).
  listSubTypes: shopFloor,
  // The design master (EP-15-S10, S11): owner and staff create designs and set a piece's design.
  createDesign: shopFloor,
  setPieceDesign: shopFloor,
  readDesign: shopFloor,
  listDesigns: shopFloor,
  countSoldOutDesigns: shopFloor,
  // Everyone.
  raiseProblem: everyone,
  // Everyone; the handler scopes them (EP-24-S8): the owner sees every problem, staff those on
  // parcels and pieces, a karigar those on his own jobs.
  listOpenProblems: everyone,
  readProblemsOn: everyone,
  // Decision 3b (EP-19-S6): staff or the owner may record these steps for the karigar; the
  // handler gives a karigar only their own job (another karigar's answers not_found).
  acceptJob: everyone,
  startJob: everyone,
  markJobReady: everyone,
  // User answer 3 (EP-20-S6): staff or the owner may hand over for a karigar without a phone.
  handOver: everyone,
  // Every picker's words (EP-15-S1); the handler gives a karigar only the entries on own jobs.
  listReference: everyone,
  // Everyone here; a karigar only on own jobs, which the file service decides (EP-09
  // file-roles.ts), so it can answer not_found or forbidden as S6, S7, S9 and S10 require.
  readFileLinks: everyone,
  createAttachment: everyone,
  listAttachments: everyone,
  // Each caller's own notices (EP-11-S10); the handler scopes them to the session's user.
  listMyNotifications: everyone,
  markNotificationRead: everyone,
  // Client telemetry (EP-37-S3, S7, S8): every signed-in screen reports its own errors and timings.
  createClientErrorReport: everyone,
  createClientTiming: everyone,
  // Karigar only, on their own jobs.
  listMyJobs: karigarOnly,
  readMyJob: karigarOnly,
  readMyBench: karigarOnly,
  updateJobNote: karigarOnly,
  confirmDueDate: karigarOnly,
  addBenchPhoto: karigarOnly,
  // The owner, or a karigar on their own gold only; the handler scopes it (EP-18-S11).
  readGoldWithKarigar: { roles: ['owner', 'karigar'], refusal: 'Only the owner or the karigar can see the gold with a karigar.' },
  readMyKarigarProfile: { roles: KARIGAR, refusal: 'Only a karigar can read their own profile.' },
  // Owner only.
  clearMismatch: ownerOnly('Only the owner can clear a mismatch.'),
  ownerSendBack: ownerOnly('Only the owner can send a parcel back.'),
  ownerRecheckTag: ownerOnly('Only the owner can send a tag back for re-checking.'),
  ownerAcceptLoss: ownerOnly('Only the owner can accept a loss.'),
  readKarigarRecentGaps: ownerOnly("Only the owner can see a karigar's recent gaps."),
  clearProblem: ownerOnly('Only the owner can clear a problem.'),
  listEditProposals: ownerOnly('Only the owner can see the edits waiting for him.'),
  ownerAgreeEdit: ownerOnly('Only the owner can approve a tag edit.'),
  applyEdit: ownerOnly('Only the owner can apply an edit.'),
  refuseEdit: ownerOnly('Only the owner can refuse an edit.'),
  ownerScrap: ownerOnly('Only the owner can mark a piece as scrap.'),
  ownerDeclineScrap: ownerOnly('Only the owner can decline a scrap request.'),
  updateDesign: ownerOnly('Only the owner can change a design.'),
  // The lists every picker reads (EP-15-S3, FR-15-3).
  createReferenceEntry: ownerOnly(LISTS_REFUSED),
  updateReferenceEntry: ownerOnly(LISTS_REFUSED),
  createSubType: ownerOnly(LISTS_REFUSED),
  updateSubType: ownerOnly(LISTS_REFUSED),
  onboardKarigar: karigarWrites,
  updateKarigarDetails: karigarWrites,
  updateKarigarWastage: karigarWrites,
  updateKarigarStatus: karigarWrites,
  linkKarigarAccount: karigarAccess,
  listKarigars: ownerOnly('Only the owner can see the karigar directory.'),
  readKarigarScorecard: ownerOnly('Only the owner can see the karigar scorecard.'),
  readOwnerQueue: ownerOnly(DECISIONS_REFUSED),
  readWentThroughToday: ownerOnly(DECISIONS_REFUSED),
  readGoldLocations: ownerOnly(DECISIONS_REFUSED),
  listKarigarsWorstFirst: ownerOnly(DECISIONS_REFUSED),
  readAgeingAlert: ownerOnly(DECISIONS_REFUSED),
  // A karigar or staff member does not see the settlement flag (EP-19-S12, decision 4a).
  readJobSettlement: ownerOnly('Only the owner can see a job settlement.'),
  eraseCustomer: ownerOnly('Only the owner can erase a customer.'),
  decideDeletionRequest: ownerOnly('Only the owner can decide a deletion request.'),
  // Access review (EP-39-S12).
  readAccessReview: ownerOnly('Only the owner can run the access review.'),
  recordAccessReview: ownerOnly('Only the owner can run the access review.'),
  onboardStaff: ownerOnly('Only the owner can onboard staff.'),
  upsertScale: ownerOnly(SCALES_REFUSED),
  createScale: ownerOnly(SCALES_REFUSED),
  updateScale: ownerOnly(SCALES_REFUSED),
  updateScaleStatus: ownerOnly(SCALES_REFUSED),
  updateScaleAssignment: ownerOnly(SCALES_REFUSED),
  readSettings: { roles: SHOP_FLOOR, refusal: 'Only the owner and staff can read the shop rules.' },
  setSetting: ownerOnly(RULES_REFUSED),
  listSettingChanges: ownerOnly('Only the owner can see the history of the shop rules.'),
  setLeadTimer: ownerOnly(RULES_REFUSED),
  readReports: ownerOnly('Only the owner can read the reports.'),
  listJobRuns: ownerOnly(JOB_RUNS_REFUSED),
  retryJobRun: ownerOnly(JOB_RUNS_REFUSED),
  listAuditEntries: ownerOnly(AUDIT_REFUSED),
  readAuditEntry: ownerOnly(AUDIT_REFUSED),
  listPoolEntries: ownerOnly(POOL_LEDGER_REFUSED),
  createOpeningEntry: ownerOnly('Only the owner can record the opening balance of the metal pool.'),
  createReturnEntry: ownerOnly('Only the owner can record gold returned to the metal pool.'),
  createAdjustmentEntry: ownerOnly('Only the owner can adjust the metal pool.'),
  readCustodySummary: ownerOnly('Only the owner can see where the gold is.'),
  readNotificationDelivery: ownerOnly(DELIVERY_REFUSED),
  // WhatsApp templates (EP-12-S2): owner only until the operations-access question is decided.
  createWhatsAppTemplate: ownerOnly(WHATSAPP_TEMPLATES_REFUSED),
  listWhatsAppTemplates: ownerOnly(WHATSAPP_TEMPLATES_REFUSED),
  createUser: usersRule,
  resendActivation: usersRule,
  updateUserProfile: usersRule,
  updateUserRole: usersRule,
  setUserQc: usersRule,
  setUserTeams: usersRule,
  deactivateUser: usersRule,
  reactivateUser: usersRule,
  unlockUser: usersRule,
  linkKarigar: usersRule,
  listUsers: usersRule,
} as const satisfies Record<PermissionName, OperationRule>;

const RULES: Readonly<Record<string, OperationRule>> = OPERATION_RULES;

/** Each role's permission list, derived from `OPERATION_RULES`. */
export const ROLE_PERMISSIONS: Readonly<Record<RoleId, readonly PermissionName[]>> = Object.freeze(
  Object.fromEntries(
    ROLE_IDS.map((role) => [
      role,
      Object.freeze(
        (Object.keys(OPERATION_RULES) as PermissionName[]).filter((op) => RULES[op]?.roles.includes(role)),
      ),
    ]),
  ) as Record<RoleId, readonly PermissionName[]>,
);

/** Whether the role may run the operation. An operation without a rule is refused. */
export function roleMay(role: RoleId, operation: string): boolean {
  return Object.hasOwn(RULES, operation) && (RULES[operation]?.roles.includes(role) ?? false);
}

/** The sentence a refused caller of the operation gets. */
export function refusalFor(operation: string): string {
  return Object.hasOwn(RULES, operation) ? (RULES[operation]?.refusal ?? DEFAULT_REFUSAL) : DEFAULT_REFUSAL;
}

/** The role's permission list, as sent in sign-in and session results. */
export function permissionsFor(role: RoleId): readonly PermissionName[] {
  return ROLE_PERMISSIONS[role];
}

/**
 * The sign-in operations are not role-gated: `public` ones run without a session, `signed_in`
 * ones need any live session.
 */
export const AUTH_OPERATION_ACCESS: Readonly<Record<AuthOperationName, 'public' | 'signed_in'>> = {
  signIn: 'public',
  requestPasswordReset: 'public',
  checkPasswordLink: 'public',
  activateAccount: 'public',
  resetPassword: 'public',
  createFirstOwner: 'public',
  readCurrentSession: 'signed_in',
  signOut: 'signed_in',
};

export interface RoleInfo {
  id: RoleId;
  label: string;
  blurb: string;
  lands: string;
  can: string[];
  cannot: string[];
}

/** What each role is, in words (mockups 11 and 25). */
export const ROLE_INFO: RoleInfo[] = [
  {
    id: 'staff',
    label: 'Staff',
    blurb: 'Showroom desk: leads, tagging, selling, proposing edits',
    lands: 'Today',
    can: [
      'Work leads and convert them',
      'Tag pieces and run the checks',
      'Release a parcel that matches',
      'Sell from stock (stock-out is for the finance team)',
      'Propose edits and request scrap',
      'Raise a problem to stop the line',
    ],
    cannot: ['Clear a mismatch', 'Apply an edit', 'Scrap a piece'],
  },
  {
    id: 'owner',
    label: 'Owner',
    blurb: 'Everything staff can do, plus clearing, applying edits and scrap',
    lands: 'Decisions',
    can: [
      'Everything staff can do',
      'Clear a mismatch or a raised problem',
      'Apply a proposed edit with a token',
      'Mark a piece as scrap',
      'Add staff, karigars and other owners, change the rules and scales',
    ],
    cannot: [],
  },
  {
    id: 'karigar',
    label: 'Karigar',
    blurb: 'Phone only: their own jobs, no prices, no customers',
    lands: 'My jobs',
    can: ['See and accept their own jobs', 'Move a job along the bench', 'Hand a job over', 'Raise a problem on their job'],
    cannot: ['See customers', 'See prices', 'See other karigars'],
  },
];
