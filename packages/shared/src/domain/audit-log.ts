/**
 * The audit log model (EP-06): the one list of action kinds, the entity each concerns, their
 * labels, the filter groups of the security log and the helpers that show an entry's values.
 * The database check on audit_entries.kind holds exactly AUDIT_ACTIONS (a test compares them),
 * and kinds use only a-z and _ so the order-safe check widening keeps them
 * (docs/setup/parallel-lanes.md). Weights in before/after values are integers of 0.0001 g.
 */
import type { AuditKind } from '../types/jewellery.js';
import { formatShopTime } from './shop-time.js';
import { unitsToGrams } from './weights.js';

export const AUDIT_ACTIONS = [
  // The 10 kinds the prototype writes (types/jewellery.ts AuditKind).
  'edit_applied',
  'edit_refused',
  'loss_accepted',
  'parcel_sent_back',
  'parcel_last_digit',
  'problem_cleared',
  'scrap_marked',
  'scrap_declined',
  'stock_out',
  'setting_changed',
  // EP-04 sign-in.
  'first_owner_created',
  'activation_link_sent',
  'password_set',
  'signed_in',
  'sign_in_failed',
  'sign_in_locked',
  'account_unlocked',
  'signed_out',
  'sessions_ended',
  'password_reset_requested',
  'password_reset',
  // EP-10 background jobs.
  'lead_marked_late',
  'job_marked_overdue',
  'job_reminder_sent',
  'edit_token_expired',
  'job_run_retried',
  // EP-05 users.
  'user_added',
  'user_edited',
  'role_changed',
  'user_deactivated',
  'user_reactivated',
  'karigar_linked',
  // EP-16 karigar master.
  'karigar_edited',
  'karigar_wastage_changed',
  'karigar_deactivated',
  'karigar_reactivated',
  // EP-09 files: attach and detach on a piece, order copy, job or lead, intake, retention.
  'file_attached',
  'file_detached',
  'po_attachment_stored',
  'file_removed_by_retention',
  // EP-06-S7: transitions the prototype does not audit (working names).
  'lead_created',
  'lead_confirmed',
  'lead_work_started',
  'lead_lost',
  'lead_not_an_order',
  'lead_item_routed_to_stock',
  'line_linked_stock',
  'line_unlinked',
  'line_routed_make',
  'lead_sold_from_stock',
  'lead_follow_up_added',
  'approval_created',
  'approval_piece_returned',
  'approval_return_mismatch',
  'approval_return_decided',
  'approval_piece_sold',
  'approval_closed',
  'approval_return_reminded',
  'approval_overdue',
  'order_copy_job_created',
  'job_accepted',
  'job_started',
  'job_marked_ready',
  'job_handed_over',
  'job_cancelled',
  'job_settled',
  // EP-20 karigar portal.
  'parcel_created',
  'parcel_reset_after_send_back',
  'job_note_updated',
  // EP-21 parcel intake and tagging.
  'parcel_arrival_recorded',
  'parcel_weighing_added',
  'parcel_weighing_removed',
  'parcel_tag_weight_recorded',
  'parcel_created_without_job',
  'tag_rechecked',
  'tag_sent_back',
  'qc_checked',
  'parcel_arrived',
  'tag_saved',
  'qc_ticked',
  'parcel_released',
  'tag_recheck_requested',
  'problem_raised',
  'edit_proposed',
  'edit_agreed',
  // EP-25: the owner's token sent, and an open proposal voided by a sale or scrap.
  'edit_token_sent',
  'edit_voided',
  'scrap_requested',
  'customer_onboarded',
  'karigar_onboarded',
  'staff_onboarded',
  'wishes_sent',
  'broadcast_sent',
  'scale_upserted',
  // EP-14 scale registry.
  'scale_added',
  'scale_edited',
  'scale_retired',
  'scale_reactivated',
  'scale_assigned',
  // EP-18 metal pool.
  'pool_opening_recorded',
  'pool_return_recorded',
  'pool_adjusted',
  // EP-17 customers.
  'customer_added',
  'customer_edited',
  'customer_consent_recorded',
  'customer_opted_out',
  'customer_erased',
  // EP-12 WhatsApp templates.
  'whatsapp_template_registered',
  'whatsapp_template_status_changed',
  // EP-33 wishes.
  'wish_sent',
  'wish_resent',
  'wish_template_changed',
  'wish_sender_changed',
  // EP-34 broadcasts and showcases (broadcast_sent is above).
  'broadcast_scheduled',
  'showcase_sent',
  'showcase_link_created',
  'showcase_link_revoked',
  // EP-15 reference lists (S12) and design master.
  'reference_entry_added',
  'reference_entry_renamed',
  'reference_entry_reordered',
  'reference_entry_retired',
  'reference_entry_reactivated',
  'design_added',
  'design_edited',
  'design_retired',
  'piece_design_set',
  // EP-22 stock and piece lifecycle: every accepted piece state transition (S11).
  'piece_state_changed',
  // EP-39 deletion requests.
  'deletion_request_recorded',
  'deletion_request_approved',
  'deletion_request_refused',
  'deletion_run_done',
  // EP-39 access review.
  'access_review_done',
  // EP-23 exact-match gate.
  'parcel_stopped',
  // Piece sets: a set made, its pieces changed, and the set sold as one stock-out.
  'set_created',
  'set_piece_added',
  'set_piece_removed',
  'set_piece_swapped',
  'set_sold',
  // Touch estimates: a customer's touch add-ons and stone rates changed.
  'customer_terms_changed',
  // Touch estimates: made, approved by a second person, sold through a stock-out.
  'estimate_created',
  'estimate_approved',
  'estimate_sold',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Compile-time check: every prototype AuditKind is still an AuditAction (EP-06-S7 AC2). */
type KindsAreActions<T extends AuditAction> = T;

export type PrototypeAuditKind = KindsAreActions<AuditKind>;

export const isAuditAction = (kind: string): kind is AuditAction => (AUDIT_ACTIONS as readonly string[]).includes(kind);

/** What each kind is called on the security log. The prototype's words are kept. */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  edit_applied: 'Edit applied',
  edit_refused: 'Edit refused',
  loss_accepted: 'Loss accepted',
  parcel_sent_back: 'Parcel sent back',
  parcel_last_digit: 'Released at the last digit',
  problem_cleared: 'Problem cleared',
  scrap_marked: 'Scrapped',
  scrap_declined: 'Scrap declined',
  stock_out: 'Stock-out',
  setting_changed: 'Rule changed',
  first_owner_created: 'First owner created',
  activation_link_sent: 'Activation link sent',
  password_set: 'Password set',
  signed_in: 'Signed in',
  sign_in_failed: 'Sign-in failed',
  sign_in_locked: 'Sign-in locked',
  account_unlocked: 'Account unlocked',
  signed_out: 'Signed out',
  sessions_ended: 'Sessions ended',
  password_reset_requested: 'Password reset requested',
  password_reset: 'Password reset',
  lead_marked_late: 'Lead marked late',
  job_marked_overdue: 'Job marked overdue',
  job_reminder_sent: 'Overdue reminder sent',
  edit_token_expired: 'Edit token expired',
  job_run_retried: 'Job run retried',
  user_added: 'User added',
  user_edited: 'User edited',
  role_changed: 'Role changed',
  user_deactivated: 'User deactivated',
  user_reactivated: 'User reactivated',
  karigar_linked: 'Karigar linked',
  karigar_edited: 'Karigar edited',
  karigar_wastage_changed: 'Wastage allowance changed',
  karigar_deactivated: 'Karigar deactivated',
  karigar_reactivated: 'Karigar reactivated',
  file_attached: 'File attached',
  file_detached: 'File detached',
  po_attachment_stored: 'PO attachment stored',
  file_removed_by_retention: 'File removed by retention',
  lead_created: 'Lead created',
  lead_confirmed: 'Lead confirmed',
  lead_work_started: 'Lead being worked',
  lead_lost: 'Lead lost',
  lead_not_an_order: 'Lead closed: not an order',
  lead_item_routed_to_stock: 'Lead item sent to stock',
  line_linked_stock: 'Lead line linked to stock',
  line_unlinked: 'Lead line unlinked',
  line_routed_make: 'Lead line sent to make',
  lead_sold_from_stock: 'Lead sold from stock',
  lead_follow_up_added: 'Lead: customer wrote again',
  approval_created: 'Memo sent on approval',
  approval_piece_returned: 'Approval piece returned',
  approval_return_mismatch: 'Approval return weight differs',
  approval_return_decided: 'Approval return decided',
  approval_piece_sold: 'Approval piece sold',
  approval_closed: 'Approval memo closed',
  approval_return_reminded: 'Approval return reminder sent',
  approval_overdue: 'Approval memo overdue',
  order_copy_job_created: 'Order copy and job created',
  job_accepted: 'Job accepted',
  job_started: 'Job started',
  job_marked_ready: 'Job ready',
  job_handed_over: 'Job handed over',
  job_cancelled: 'Job cancelled',
  job_settled: 'Job settled',
  parcel_created: 'Parcel made at hand-over',
  parcel_reset_after_send_back: 'Parcel reset after send-back',
  job_note_updated: 'Bench note updated',
  parcel_arrival_recorded: 'Parcel weighed in',
  parcel_weighing_added: 'Parcel tray added',
  parcel_weighing_removed: 'Parcel tray removed',
  parcel_tag_weight_recorded: 'Parcel tag weight recorded',
  parcel_created_without_job: 'Parcel received with no job',
  tag_rechecked: 'Tag re-checked',
  tag_sent_back: 'Tag sent back',
  qc_checked: 'Piece checked',
  parcel_arrived: 'Parcel arrived',
  tag_saved: 'Tag saved',
  qc_ticked: 'QC ticked',
  parcel_released: 'Parcel released',
  tag_recheck_requested: 'Tag recheck asked',
  problem_raised: 'Problem raised',
  edit_proposed: 'Edit proposed',
  edit_agreed: 'Edit agreed',
  edit_token_sent: 'Edit token sent',
  edit_voided: 'Edit voided',
  scrap_requested: 'Scrap requested',
  customer_onboarded: 'Customer added',
  karigar_onboarded: 'Karigar added',
  staff_onboarded: 'Staff added',
  wishes_sent: 'Wishes sent',
  broadcast_sent: 'Broadcast sent',
  scale_upserted: 'Scale saved',
  scale_added: 'Scale added',
  scale_edited: 'Scale edited',
  scale_retired: 'Scale retired',
  scale_reactivated: 'Scale reactivated',
  scale_assigned: 'Scale assigned to a counter',
  pool_opening_recorded: 'Pool opening recorded',
  pool_return_recorded: 'Gold returned to the pool',
  pool_adjusted: 'Pool adjusted',
  customer_added: 'Customer added',
  customer_edited: 'Customer edited',
  customer_consent_recorded: 'Consent recorded',
  customer_opted_out: 'Customer opted out',
  customer_erased: 'Customer erased',
  whatsapp_template_registered: 'WhatsApp template registered',
  whatsapp_template_status_changed: 'WhatsApp template status changed',
  wish_sent: 'Wish sent',
  wish_resent: 'Wish sent again',
  wish_template_changed: 'Wish message changed',
  wish_sender_changed: 'Wish senders changed',
  broadcast_scheduled: 'Broadcast scheduled',
  showcase_sent: 'Showcase sent',
  showcase_link_created: 'Showcase link created',
  showcase_link_revoked: 'Showcase link revoked',
  reference_entry_added: 'List entry added',
  reference_entry_renamed: 'List entry renamed',
  reference_entry_reordered: 'List entry moved',
  reference_entry_retired: 'List entry retired',
  reference_entry_reactivated: 'List entry reactivated',
  design_added: 'Design added',
  design_edited: 'Design edited',
  design_retired: 'Design retired',
  piece_design_set: 'Piece design set',
  piece_state_changed: 'Piece state changed',
  deletion_request_recorded: 'Deletion request recorded',
  deletion_request_approved: 'Deletion request approved',
  deletion_request_refused: 'Deletion request refused',
  deletion_run_done: 'Deletion carried out',
  access_review_done: 'Access review done',
  parcel_stopped: 'Parcel stopped',
  set_created: 'Set created',
  set_piece_added: 'Piece added to set',
  set_piece_removed: 'Piece removed from set',
  set_piece_swapped: 'Piece swapped in set',
  set_sold: 'Set sold',
  customer_terms_changed: 'Customer terms changed',
  estimate_created: 'Estimate made',
  estimate_approved: 'Estimate approved',
  estimate_sold: 'Estimate sold',
};

/** What an entry can be about. "invoice" is not one: the app never holds invoices. */
export const AUDIT_ENTITY_TYPES = [
  'piece',
  'parcel',
  'lead',
  'job',
  'edit',
  'problem',
  'scrap_request',
  'stock_out',
  'setting',
  'user',
  'scale',
  'karigar',
  'customer',
  'broadcast',
  'wish',
  'session',
  'job_run',
  'order_copy',
  'metal_pool',
  'whatsapp_template',
  'wish_template',
  'wish_sender',
  'design',
  'reference_list',
  'deletion_request',
  'access_review',
  'showcase',
  'approval',
  'piece_set',
  'estimate',
] as const;

export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

/** The entity type an entry of each kind concerns (the writer's default). */
export const AUDIT_ACTION_ENTITY: Record<AuditAction, AuditEntityType> = {
  edit_applied: 'edit',
  edit_refused: 'edit',
  loss_accepted: 'parcel',
  parcel_sent_back: 'parcel',
  parcel_last_digit: 'parcel',
  problem_cleared: 'problem',
  scrap_marked: 'scrap_request',
  scrap_declined: 'scrap_request',
  stock_out: 'stock_out',
  setting_changed: 'setting',
  first_owner_created: 'user',
  activation_link_sent: 'user',
  password_set: 'user',
  signed_in: 'session',
  sign_in_failed: 'user',
  sign_in_locked: 'user',
  account_unlocked: 'user',
  signed_out: 'session',
  sessions_ended: 'user',
  password_reset_requested: 'user',
  password_reset: 'user',
  lead_marked_late: 'lead',
  job_marked_overdue: 'job',
  job_reminder_sent: 'job',
  edit_token_expired: 'edit',
  job_run_retried: 'job_run',
  user_added: 'user',
  user_edited: 'user',
  role_changed: 'user',
  user_deactivated: 'user',
  user_reactivated: 'user',
  karigar_linked: 'user',
  karigar_edited: 'karigar',
  karigar_wastage_changed: 'karigar',
  karigar_deactivated: 'karigar',
  karigar_reactivated: 'karigar',
  // A file entry is about the file's owner; the writer passes the owner's type.
  file_attached: 'piece',
  file_detached: 'piece',
  po_attachment_stored: 'lead',
  file_removed_by_retention: 'piece',
  lead_created: 'lead',
  lead_confirmed: 'lead',
  lead_work_started: 'lead',
  lead_lost: 'lead',
  lead_not_an_order: 'lead',
  lead_item_routed_to_stock: 'lead',
  line_linked_stock: 'lead',
  line_unlinked: 'lead',
  line_routed_make: 'lead',
  lead_sold_from_stock: 'lead',
  lead_follow_up_added: 'lead',
  approval_created: 'approval',
  approval_piece_returned: 'approval',
  approval_return_mismatch: 'approval',
  approval_return_decided: 'approval',
  approval_piece_sold: 'approval',
  approval_closed: 'approval',
  approval_return_reminded: 'approval',
  approval_overdue: 'approval',
  order_copy_job_created: 'job',
  job_accepted: 'job',
  job_started: 'job',
  job_marked_ready: 'job',
  job_handed_over: 'job',
  job_cancelled: 'job',
  job_settled: 'job',
  parcel_created: 'parcel',
  parcel_reset_after_send_back: 'parcel',
  job_note_updated: 'job',
  parcel_arrival_recorded: 'parcel',
  parcel_weighing_added: 'parcel',
  parcel_weighing_removed: 'parcel',
  parcel_tag_weight_recorded: 'parcel',
  parcel_created_without_job: 'parcel',
  tag_rechecked: 'piece',
  tag_sent_back: 'piece',
  qc_checked: 'piece',
  parcel_arrived: 'parcel',
  tag_saved: 'piece',
  qc_ticked: 'piece',
  parcel_released: 'parcel',
  tag_recheck_requested: 'piece',
  problem_raised: 'problem',
  edit_proposed: 'edit',
  edit_agreed: 'edit',
  edit_token_sent: 'edit',
  edit_voided: 'edit',
  scrap_requested: 'scrap_request',
  customer_onboarded: 'customer',
  karigar_onboarded: 'karigar',
  staff_onboarded: 'user',
  wishes_sent: 'wish',
  broadcast_sent: 'broadcast',
  scale_upserted: 'scale',
  scale_added: 'scale',
  scale_edited: 'scale',
  scale_retired: 'scale',
  scale_reactivated: 'scale',
  scale_assigned: 'scale',
  pool_opening_recorded: 'metal_pool',
  pool_return_recorded: 'metal_pool',
  pool_adjusted: 'metal_pool',
  customer_added: 'customer',
  customer_edited: 'customer',
  customer_consent_recorded: 'customer',
  customer_opted_out: 'customer',
  customer_erased: 'customer',
  whatsapp_template_registered: 'whatsapp_template',
  whatsapp_template_status_changed: 'whatsapp_template',
  wish_sent: 'wish',
  wish_resent: 'wish',
  wish_template_changed: 'wish_template',
  wish_sender_changed: 'wish_sender',
  broadcast_scheduled: 'broadcast',
  showcase_sent: 'showcase',
  showcase_link_created: 'showcase',
  showcase_link_revoked: 'showcase',
  reference_entry_added: 'reference_list',
  reference_entry_renamed: 'reference_list',
  reference_entry_reordered: 'reference_list',
  reference_entry_retired: 'reference_list',
  reference_entry_reactivated: 'reference_list',
  design_added: 'design',
  design_edited: 'design',
  design_retired: 'design',
  piece_design_set: 'piece',
  piece_state_changed: 'piece',
  deletion_request_recorded: 'deletion_request',
  deletion_request_approved: 'deletion_request',
  deletion_request_refused: 'deletion_request',
  deletion_run_done: 'deletion_request',
  access_review_done: 'access_review',
  parcel_stopped: 'parcel',
  set_created: 'piece_set',
  set_piece_added: 'piece_set',
  set_piece_removed: 'piece_set',
  set_piece_swapped: 'piece_set',
  set_sold: 'piece_set',
  customer_terms_changed: 'customer',
  estimate_created: 'estimate',
  estimate_approved: 'estimate',
  estimate_sold: 'estimate',
};

/** Who can be an entry's actor: a person by role, a System job or integration, or first-time setup. */
export const AUDIT_ACTOR_ROLES = ['owner', 'staff', 'karigar', 'system', 'setup'] as const;

export type AuditActorRole = (typeof AUDIT_ACTOR_ROLES)[number];

export const AUDIT_GROUP_IDS = ['all', 'edits', 'losses', 'problems', 'scrap', 'stock-out', 'rules', 'jobs', 'parcels', 'pieces', 'leads', 'approvals', 'reference'] as const;

export type AuditGroupId = (typeof AUDIT_GROUP_IDS)[number];

export interface AuditGroup {
  id: AuditGroupId;
  label: string;
  /** Empty for Everything, which shows every kind. */
  kinds: readonly AuditAction[];
}

/**
 * The security log's filter groups: the prototype ones, Karigar jobs (EP-19-S14), Parcels and
 * tagging (EP-21-S14), Piece states (EP-22-S11) and Lists and designs (EP-15-S12). Other kinds
 * added since are under Everything only.
 */
export const AUDIT_GROUPS: readonly AuditGroup[] = [
  { id: 'all', label: 'Everything', kinds: [] },
  {
    id: 'edits',
    label: 'Tag edits',
    kinds: ['edit_proposed', 'edit_token_sent', 'edit_applied', 'edit_refused', 'edit_voided', 'edit_token_expired'],
  },
  { id: 'losses', label: 'Parcels and losses', kinds: ['loss_accepted', 'parcel_sent_back', 'parcel_last_digit', 'parcel_stopped'] },
  { id: 'problems', label: 'Problems', kinds: ['problem_raised', 'problem_cleared'] },
  { id: 'scrap', label: 'Scrap', kinds: ['scrap_requested', 'scrap_marked', 'scrap_declined'] },
  { id: 'stock-out', label: 'Stock-out', kinds: ['stock_out'] },
  { id: 'rules', label: 'Rules', kinds: ['setting_changed'] },
  {
    id: 'jobs',
    label: 'Karigar jobs',
    kinds: [
      'order_copy_job_created',
      'job_accepted',
      'job_started',
      'job_marked_ready',
      'job_handed_over',
      'job_cancelled',
      'job_settled',
      'parcel_created',
      'parcel_reset_after_send_back',
      'job_note_updated',
      'job_marked_overdue',
      'job_reminder_sent',
    ],
  },
  {
    id: 'parcels',
    label: 'Parcels and tagging',
    kinds: [
      'parcel_arrival_recorded',
      'parcel_weighing_added',
      'parcel_weighing_removed',
      'parcel_tag_weight_recorded',
      'parcel_created_without_job',
      'tag_saved',
      'tag_rechecked',
      'tag_sent_back',
      'qc_checked',
    ],
  },
  { id: 'pieces', label: 'Piece states', kinds: ['piece_state_changed'] },
  { id: 'leads', label: 'Leads', kinds: ['lead_created', 'lead_confirmed', 'lead_work_started', 'lead_lost', 'lead_not_an_order', 'lead_marked_late', 'line_linked_stock', 'line_unlinked', 'line_routed_make', 'lead_sold_from_stock', 'lead_follow_up_added'] },
  { id: 'approvals', label: 'On approval', kinds: ['approval_created', 'approval_piece_returned', 'approval_return_mismatch', 'approval_return_decided', 'approval_piece_sold', 'approval_closed', 'approval_return_reminded', 'approval_overdue'] },
  {
    id: 'reference',
    label: 'Lists and designs',
    kinds: [
      'reference_entry_added',
      'reference_entry_renamed',
      'reference_entry_reordered',
      'reference_entry_retired',
      'reference_entry_reactivated',
      'design_added',
      'design_edited',
      'design_retired',
      'piece_design_set',
    ],
  },
];

/** The kinds a group shows; Everything shows every kind. */
export function kindsOfGroup(id: AuditGroupId): readonly AuditAction[] {
  if (id === 'all') return AUDIT_ACTIONS;
  return AUDIT_GROUPS.find((g) => g.id === id)?.kinds ?? [];
}

/**
 * The kind each transition writes when its feature epic ports it (EP-06-S7 AC1). releaseHold
 * has none: v1 has no holds.
 */
export const TRANSITION_AUDIT_KINDS = {
  createLead: 'lead_created',
  confirmLead: 'lead_confirmed',
  startWorkingLead: 'lead_work_started',
  markLeadLost: 'lead_lost',
  routeLeadItemToStock: 'line_linked_stock',
  createOrderCopyAndJob: 'order_copy_job_created',
  acceptJob: 'job_accepted',
  startJob: 'job_started',
  markJobReady: 'job_marked_ready',
  handOver: 'job_handed_over',
  recordParcelArrival: 'parcel_arrival_recorded',
  saveTag: 'tag_saved',
  qcTick: 'qc_checked',
  releaseParcel: 'piece_state_changed',
  ownerRecheckTag: 'tag_recheck_requested',
  raiseProblem: 'problem_raised',
  proposeEdit: 'edit_proposed',
  ownerAgreeEdit: 'edit_token_sent',
  requestScrap: 'scrap_requested',
  onboardCustomer: 'customer_onboarded',
  onboardKarigar: 'karigar_onboarded',
  onboardStaff: 'staff_onboarded',
  sendWishes: 'wish_sent',
  sendBroadcast: 'broadcast_sent',
  upsertScale: 'scale_upserted',
} as const satisfies Record<string, AuditAction>;

/** A before/after key that holds a weight in units of 0.0001 g: grossG, stoneG, lossG, netG. */
export const isWeightKey = (key: string): boolean => /[a-z]G$/.test(key);

/** One before or after value as the log shows it: weights in grams to four decimals, nothing as "—". */
export function formatAuditValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (isWeightKey(key) && typeof value === 'number' && Number.isSafeInteger(value)) return `${unitsToGrams(value)} g`;
  if (Array.isArray(value)) return value.map((v) => formatAuditValue(key, v)).join(', ');
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([k, v]) => `${k}: ${formatAuditValue(k, v)}`)
      .join(', ');
  }
  return String(value);
}

/** "48.6500 g → 48.6100 g (-0.0400 g)" for two weights in units. */
export function weightChangeText(before: number, after: number): string {
  const delta = after - before;
  const sign = delta > 0 ? '+' : '';
  return `${unitsToGrams(before)} g → ${unitsToGrams(after)} g (${sign}${unitsToGrams(delta)} g)`;
}

const FIELD_LABELS: Record<string, string> = {
  grossG: 'Gross weight',
  stoneG: 'Stone weight',
  lossG: 'Loss',
  state: 'State',
  note: 'Note',
};

export interface AuditFieldRow {
  field: string;
  label: string;
  before: string;
  after: string;
}

type Values = Record<string, unknown> | null | undefined;

/** One row per field in either value, formatted for the entry's detail. */
export function auditFieldRows(before: Values, after: Values): AuditFieldRow[] {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return keys.map((field) => ({
    field,
    label: FIELD_LABELS[field] ?? field,
    before: formatAuditValue(field, before?.[field]),
    after: formatAuditValue(field, after?.[field]),
  }));
}

/**
 * "Sanjay Seth (owner)"; a System actor as "Scheduler (System)", and a job's stored name
 * "System (SLA breach job)" as "SLA breach job (System)".
 */
export function auditActorLabel({ actorName, actorRole }: { actorName: string; actorRole: string }): string {
  if (actorRole === 'system') {
    const job = /^System \((.+)\)$/.exec(actorName);
    return `${job ? job[1] : actorName} (System)`;
  }
  if (actorRole === 'setup') return actorName;
  return `${actorName} (${actorRole})`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "22 Nov 2026, 14:32 IST" for a UTC time (ISO text or epoch ms), in shop time. */
export function fmtAuditTime(at: string | number): string {
  const ms = typeof at === 'number' ? at : Date.parse(at);
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(formatShopTime(ms));
  if (!m) throw new Error(`Not a time: ${JSON.stringify(at)}`);
  const [, year, month, day, hour, minute] = m;
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}, ${hour}:${minute} IST`;
}
