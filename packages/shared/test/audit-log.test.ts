import { describe, expect, it } from 'vitest';
import {
  AUDIT_ACTION_ENTITY,
  AUDIT_ACTION_LABELS,
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  AUDIT_GROUP_IDS,
  AUDIT_GROUPS,
  auditActorLabel,
  auditFieldRows,
  fmtAuditTime,
  formatAuditValue,
  isWeightKey,
  kindsOfGroup,
  TRANSITION_AUDIT_KINDS,
  weightChangeText,
} from '../src/index.js';

describe('audit action list', () => {
  it('EP-06-S7 AC1: has one kind for each transition not audited today, and none for releaseHold', () => {
    expect(Object.keys(TRANSITION_AUDIT_KINDS).sort()).toEqual(
      [
        'createLead',
        'confirmLead',
        'startWorkingLead',
        'markLeadLost',
        'routeLeadItemToStock',
        'createOrderCopyAndJob',
        'acceptJob',
        'startJob',
        'markJobReady',
        'handOver',
        'recordParcelArrival',
        'saveTag',
        'qcTick',
        'releaseParcel',
        'ownerRecheckTag',
        'raiseProblem',
        'proposeEdit',
        'ownerAgreeEdit',
        'requestScrap',
        'onboardCustomer',
        'onboardKarigar',
        'onboardStaff',
        'sendWishes',
        'sendBroadcast',
        'upsertScale',
      ].sort(),
    );
    expect(TRANSITION_AUDIT_KINDS).not.toHaveProperty('releaseHold');
    const kinds = Object.values(TRANSITION_AUDIT_KINDS);
    expect(new Set(kinds).size).toBe(kinds.length);
    for (const kind of kinds) expect(AUDIT_ACTIONS).toContain(kind);
    expect(TRANSITION_AUDIT_KINDS.markLeadLost).toBe('lead_lost');
    expect(TRANSITION_AUDIT_KINDS.handOver).toBe('job_handed_over');
  });
  it('EP-06-S7 AC2: keeps the 10 prototype kinds with the same names', () => {
    for (const kind of [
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
    ]) {
      expect(AUDIT_ACTIONS).toContain(kind);
    }
    expect(AUDIT_ACTION_LABELS.edit_applied).toBe('Edit applied');
    expect(AUDIT_ACTION_LABELS.setting_changed).toBe('Rule changed');
    // EP-30-S9: the three line kinds, and the old link kind now maps to the first.
    expect(AUDIT_ACTION_LABELS.line_linked_stock).toBe('Lead line linked to stock');
    expect(AUDIT_ACTION_LABELS.line_unlinked).toBe('Lead line unlinked');
    expect(AUDIT_ACTION_LABELS.line_routed_make).toBe('Lead line sent to make');
    expect(AUDIT_ACTION_LABELS.lead_sold_from_stock).toBe('Lead sold from stock');
    expect(AUDIT_ACTION_ENTITY.lead_sold_from_stock).toBe('lead');
    expect(AUDIT_ACTION_ENTITY.line_linked_stock).toBe('lead');
    expect(TRANSITION_AUDIT_KINDS.routeLeadItemToStock).toBe('line_linked_stock');
  });
  it('on approval: the eight memo kinds are about an approval, and the On approval group holds exactly them', () => {
    const kinds = ['approval_created', 'approval_piece_returned', 'approval_return_mismatch', 'approval_return_decided', 'approval_piece_sold', 'approval_closed', 'approval_return_reminded', 'approval_overdue'] as const;
    for (const kind of kinds) {
      expect(AUDIT_ACTIONS).toContain(kind);
      expect(AUDIT_ACTION_ENTITY[kind]).toBe('approval');
    }
    expect(AUDIT_ENTITY_TYPES).toContain('approval');
    expect(AUDIT_GROUPS.find((g) => g.id === 'approvals')?.label).toBe('On approval');
    expect(kindsOfGroup('approvals')).toEqual([...kinds]);
  });
  it('kinds are unique, use only a-z and _, and each has a label and an entity type', () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
    expect(AUDIT_ACTIONS).toHaveLength(142);
    for (const kind of AUDIT_ACTIONS) {
      expect(kind).toMatch(/^[a-z_]+$/);
      expect(AUDIT_ACTION_LABELS[kind]).toBeTruthy();
      expect(AUDIT_ENTITY_TYPES).toContain(AUDIT_ACTION_ENTITY[kind]);
    }
    for (const type of AUDIT_ENTITY_TYPES) expect(type).toMatch(/^[a-z_]+$/);
    expect(AUDIT_ENTITY_TYPES).not.toContain('invoice');
  });
});

describe('audit groups', () => {
  it('EP-06-S10 AC5: each kind is in at most one group, and the groups are the prototype ones', () => {
    expect(AUDIT_GROUPS.map((g) => g.id)).toEqual([...AUDIT_GROUP_IDS]);
    const seen = AUDIT_GROUPS.filter((g) => g.id !== 'all').flatMap((g) => g.kinds);
    expect(new Set(seen).size).toBe(seen.length);
    // EP-25: every step of a tag edit is under Tag edits.
    expect(kindsOfGroup('edits')).toEqual(['edit_proposed', 'edit_token_sent', 'edit_applied', 'edit_refused', 'edit_voided', 'edit_token_expired']);
    expect(kindsOfGroup('rules')).toEqual(['setting_changed']);
    expect(kindsOfGroup('all')).toEqual(AUDIT_ACTIONS);
    // EP-28-S14 AC5, EP-30-S9 AC5: the "Leads" group holds the lead kinds and the three line kinds.
    expect(AUDIT_GROUPS.find((g) => g.id === 'leads')?.label).toBe('Leads');
    expect(kindsOfGroup('leads')).toEqual(['lead_created', 'lead_confirmed', 'lead_work_started', 'lead_lost', 'lead_not_an_order', 'lead_marked_late', 'line_linked_stock', 'line_unlinked', 'line_routed_make', 'lead_sold_from_stock', 'lead_follow_up_added']);
  });
  it('EP-19-S14: the Karigar jobs group holds every job kind, the two new ones included', () => {
    expect(AUDIT_GROUPS.find((g) => g.id === 'jobs')?.label).toBe('Karigar jobs');
    expect(kindsOfGroup('jobs')).toEqual([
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
    ]);
    const parcelKinds = ['parcel_created', 'parcel_reset_after_send_back'];
    for (const kind of kindsOfGroup('jobs')) expect(AUDIT_ACTION_ENTITY[kind], kind).toBe(parcelKinds.includes(kind) ? 'parcel' : 'job');
    expect(AUDIT_ACTION_LABELS.job_cancelled).toBe('Job cancelled');
    expect(AUDIT_ACTION_LABELS.job_settled).toBe('Job settled');
  });
  it('EP-21-S14: the Parcels and tagging group holds the intake kinds, parcel kinds on the parcel and tag kinds on the piece', () => {
    expect(AUDIT_GROUPS.find((g) => g.id === 'parcels')?.label).toBe('Parcels and tagging');
    expect(kindsOfGroup('parcels')).toEqual([
      'parcel_arrival_recorded',
      'parcel_weighing_added',
      'parcel_weighing_removed',
      'parcel_tag_weight_recorded',
      'parcel_created_without_job',
      'tag_saved',
      'tag_rechecked',
      'tag_sent_back',
      'qc_checked',
    ]);
    for (const kind of kindsOfGroup('parcels')) {
      expect(AUDIT_ACTION_ENTITY[kind], kind).toBe(kind.startsWith('parcel_') ? 'parcel' : 'piece');
    }
    expect(TRANSITION_AUDIT_KINDS.recordParcelArrival).toBe('parcel_arrival_recorded');
    expect(TRANSITION_AUDIT_KINDS.qcTick).toBe('qc_checked');
    // The old kinds stay readable on entries already written.
    expect(AUDIT_ACTIONS).toContain('parcel_arrived');
    expect(AUDIT_ACTIONS).toContain('qc_ticked');
  });
  it('EP-15-S12: the Lists and designs group holds the list and design kinds, list kinds on a reference list', () => {
    expect(AUDIT_GROUPS.find((g) => g.id === 'reference')?.label).toBe('Lists and designs');
    expect(kindsOfGroup('reference')).toEqual([
      'reference_entry_added',
      'reference_entry_renamed',
      'reference_entry_reordered',
      'reference_entry_retired',
      'reference_entry_reactivated',
      'design_added',
      'design_edited',
      'design_retired',
      'piece_design_set',
    ]);
    for (const kind of kindsOfGroup('reference')) {
      const entity = kind.startsWith('reference_entry_') ? 'reference_list' : kind === 'piece_design_set' ? 'piece' : 'design';
      expect(AUDIT_ACTION_ENTITY[kind], kind).toBe(entity);
    }
    expect(AUDIT_ACTION_LABELS.reference_entry_renamed).toBe('List entry renamed');
  });
  it('EP-22-S11: the Piece states group holds piece_state_changed, on the piece', () => {
    expect(AUDIT_GROUPS.find((g) => g.id === 'pieces')?.label).toBe('Piece states');
    expect(kindsOfGroup('pieces')).toEqual(['piece_state_changed']);
    expect(AUDIT_ACTION_ENTITY.piece_state_changed).toBe('piece');
    expect(AUDIT_ACTION_LABELS.piece_state_changed).toBe('Piece state changed');
  });
});

describe('audit values', () => {
  it('EP-06-S5 AC2: shows weights in grams to four decimals, and the change', () => {
    expect(isWeightKey('grossG')).toBe(true);
    expect(isWeightKey('lossG')).toBe(true);
    expect(isWeightKey('tagNo')).toBe(false);
    expect(formatAuditValue('grossG', 486500)).toBe('48.6500 g');
    expect(formatAuditValue('grossG', 486100)).toBe('48.6100 g');
    expect(weightChangeText(486500, 486100)).toBe('48.6500 g → 48.6100 g (-0.0400 g)');
    expect(weightChangeText(486100, 486500)).toBe('48.6100 g → 48.6500 g (+0.0400 g)');
  });
  it('formats nothing, lists and objects', () => {
    expect(formatAuditValue('note', null)).toBe('—');
    expect(formatAuditValue('state', 'lost')).toBe('lost');
    expect(formatAuditValue('notifyChannels', { whatsapp: true, email: false })).toBe('whatsapp: true, email: false');
    expect(auditFieldRows({ grossG: 486500, note: null }, { grossG: 486100, state: 'lost' })).toEqual([
      { field: 'grossG', label: 'Gross weight', before: '48.6500 g', after: '48.6100 g' },
      { field: 'note', label: 'Note', before: '—', after: '—' },
      { field: 'state', label: 'State', before: '—', after: 'lost' },
    ]);
    expect(auditFieldRows(null, { phone: '+91 ••••• 71145' })).toEqual([
      { field: 'phone', label: 'phone', before: '—', after: '+91 ••••• 71145' },
    ]);
  });
});

describe('audit actor and time', () => {
  it('EP-06-S9 AC2: an entry at 09:02 UTC shows 14:32 IST and "Sanjay Seth (owner)"', () => {
    expect(fmtAuditTime('2026-11-22T09:02:00.000Z')).toBe('22 Nov 2026, 14:32 IST');
    expect(fmtAuditTime(Date.parse('2026-03-01T18:30:00.000Z'))).toBe('2 Mar 2026, 00:00 IST');
    expect(auditActorLabel({ actorName: 'Sanjay Seth', actorRole: 'owner' })).toBe('Sanjay Seth (owner)');
  });
  it('EP-06-S11 AC3: a System actor shows as "Scheduler (System)"', () => {
    expect(auditActorLabel({ actorName: 'Scheduler', actorRole: 'system' })).toBe('Scheduler (System)');
    expect(auditActorLabel({ actorName: 'System (SLA breach job)', actorRole: 'system' })).toBe('SLA breach job (System)');
  });
});
