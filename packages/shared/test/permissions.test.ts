import { describe, expect, it } from 'vitest';
import {
  AUTH_OPERATION_ACCESS,
  authContract,
  contract,
  OPERATION_RULES,
  PLANNED_OPERATIONS,
  permissionsFor,
  ROLE_IDS,
  ROLE_INFO,
  ROLE_PERMISSIONS,
  refusalFor,
  roleMay,
  USER_MESSAGES,
} from '../src/index.js';

const OWNER_EXTRAS = [
  'clearMismatch',
  'clearProblem',
  'applyEdit',
  'ownerScrap',
  'onboardStaff',
  'onboardKarigar',
  'updateKarigarDetails',
  'updateKarigarWastage',
  'updateKarigarStatus',
  'linkKarigarAccount',
  'listKarigars',
  'readKarigarScorecard',
  'upsertScale',
  'setSetting',
  'listSettingChanges',
  'listJobRuns',
  'retryJobRun',
  'listAuditEntries',
  'readAuditEntry',
  'createUser',
  'updateUserRole',
  'listUsers',
  'listPoolEntries',
  'createOpeningEntry',
  'createReturnEntry',
  'createAdjustmentEntry',
  'readCustodySummary',
  'updateDesign',
  'createReferenceEntry',
  'updateReferenceEntry',
];

const KARIGAR_OWN_JOB_OPS = ['listMyJobs', 'readMyJob', 'readMyBench', 'updateJobNote', 'confirmDueDate', 'addBenchPhoto'];
/**
 * Job steps a karigar takes on their own job, which staff or the owner may record for them (EP-19
 * decision 3b; the hand-over by EP-20 user answer 3).
 */
const JOB_STEP_OPS = ['acceptJob', 'startJob', 'markJobReady', 'handOver'];

/** File operations a karigar may call; the file service limits them to own jobs (EP-09). */
const KARIGAR_OWN_JOB_FILE_OPS = ['readFileLinks', 'createAttachment', 'listAttachments'];
/** The karigar's own gold with them (EP-18-S11); the handler answers only their own. */
const KARIGAR_OWN_GOLD_OPS = ['readGoldWithKarigar'];
describe('permission list (EP-05-S1)', () => {
  it('AC1: has exactly the three roles', () => {
    expect([...ROLE_IDS].sort()).toEqual(['karigar', 'owner', 'staff']);
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual(['karigar', 'owner', 'staff']);
  });

  it('AC2: staff may work leads, tag, release, sell, propose edits and request scrap, but not the owner extras', () => {
    const staff = ROLE_PERMISSIONS.staff;
    for (const op of [
      'createLead',
      'markLeadLost',
      // EP-28: the inbox, one lead, start working and the late-leads summary.
      'listLeads',
      'readLead',
      'startWorkingLead',
      'readLateLeads',
      'saveTag',
      'qcTick',
      'releaseParcel',
      'stockOut',
      'proposeEdit',
      'requestScrap',
      'raiseProblem',
    ]) {
      expect(staff, op).toContain(op);
    }
    for (const op of OWNER_EXTRAS) expect(staff, op).not.toContain(op);
    for (const op of KARIGAR_OWN_JOB_OPS) expect(staff, op).not.toContain(op);
    for (const op of [...KARIGAR_OWN_JOB_FILE_OPS, 'deleteAttachment']) expect(staff, op).toContain(op);
    for (const op of JOB_STEP_OPS) expect(staff, op).toContain(op);
  });

  it('AC3: owner may do everything staff may, plus the owner extras', () => {
    const owner = ROLE_PERMISSIONS.owner;
    for (const op of ROLE_PERMISSIONS.staff) expect(owner, op).toContain(op);
    for (const op of OWNER_EXTRAS) expect(owner, op).toContain(op);
  });

  it('AC4: karigar may only work their own jobs and raise a problem', () => {
    expect([...ROLE_PERMISSIONS.karigar].sort()).toEqual(
      [
        ...KARIGAR_OWN_JOB_OPS,
        ...JOB_STEP_OPS,
        ...KARIGAR_OWN_JOB_FILE_OPS,
        ...KARIGAR_OWN_GOLD_OPS,
        'raiseProblem',
        // The open problems on their own jobs (EP-24-S8); the handler scopes them.
        'listOpenProblems',
        'readProblemsOn',
        'readMyKarigarProfile',
        'listReference',
        // Their own notices only (EP-11-S10); the handler scopes them to the session's user.
        'listMyNotifications',
        'markNotificationRead',
        // Client telemetry from the portal (EP-37-S3, S7, S8).
        'createClientErrorReport',
        'createClientTiming',
      ].sort(),
    );
    const reads = ROLE_PERMISSIONS.karigar.filter((op) => /^(list|read)/.test(op));
    expect(reads.sort()).toEqual([
      'listAttachments',
      'listMyJobs',
      'listMyNotifications',
      'listOpenProblems',
      'listReference',
      'readFileLinks',
      'readGoldWithKarigar',
      'readMyBench',
      'readMyJob',
      'readMyKarigarProfile',
      'readProblemsOn',
    ]);
  });

  it('EP-14: staff and owner use the scale picker, memory and ceiling; a karigar does not', () => {
    for (const op of ['listScales', 'readMyLastScale', 'setMyLastScale', 'computeCeiling']) {
      expect(roleMay('staff', op), op).toBe(true);
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('karigar', op), op).toBe(false);
    }
    expect(PLANNED_OPERATIONS).toContain('upsertScale');
  });
  it('EP-14-S4: only the owner registers, edits and retires a scale, with the owner-only sentence', () => {
    for (const op of ['createScale', 'updateScale', 'updateScaleStatus', 'updateScaleAssignment']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(false);
      expect(roleMay('karigar', op), op).toBe(false);
      expect(refusalFor(op), op).toBe('Only the owner can change the scales.');
    }
  });
  it('EP-18: staff and owner read the pool balance, the owner alone reads the ledger and posts, a karigar reads only their own gold', () => {
    expect(roleMay('staff', 'readPoolBalance')).toBe(true);
    expect(roleMay('owner', 'readPoolBalance')).toBe(true);
    expect(roleMay('karigar', 'readPoolBalance')).toBe(false);
    for (const op of ['listPoolEntries', 'createOpeningEntry', 'createReturnEntry', 'createAdjustmentEntry', 'readCustodySummary']) {
      expect(ROLE_PERMISSIONS.owner, op).toContain(op);
      expect(roleMay('staff', op), op).toBe(false);
      expect(roleMay('karigar', op), op).toBe(false);
      expect(refusalFor(op), op).toMatch(/^Only the owner can /);
    }
    expect(roleMay('owner', 'readGoldWithKarigar')).toBe(true);
    expect(roleMay('karigar', 'readGoldWithKarigar')).toBe(true);
    expect(roleMay('staff', 'readGoldWithKarigar')).toBe(false);
  });
  it('EP-15: everyone reads the lists, the shop floor reserves tags, checks HUIDs and keeps designs, the owner alone changes one', () => {
    for (const role of ROLE_IDS) expect(roleMay(role, 'listReference'), role).toBe(true);
    for (const op of ['reserveTagNumber', 'checkHuid', 'createDesign', 'setPieceDesign', 'readDesign', 'listDesigns', 'countSoldOutDesigns']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(true);
      expect(roleMay('karigar', op), op).toBe(false);
      expect(refusalFor(op), op).toBe('A karigar can only work on their own jobs.');
    }
    expect(roleMay('owner', 'updateDesign')).toBe(true);
    expect(roleMay('staff', 'updateDesign')).toBe(false);
    expect(roleMay('karigar', 'updateDesign')).toBe(false);
    expect(refusalFor('updateDesign')).toBe('Only the owner can change a design.');
  });
  it('EP-15-S3 (FR-15-3): only the owner adds, renames, moves or retires a list entry', () => {
    for (const op of ['createReferenceEntry', 'updateReferenceEntry']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(false);
      expect(roleMay('karigar', op), op).toBe(false);
      expect(refusalFor(op), op).toBe('Only the owner can change the lists.');
    }
  });
  it('EP-22: the shop floor reads stock and its totals; a karigar has no stock read', () => {
    for (const op of ['readPiece', 'listPieces', 'readStockTotals']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(true);
      expect(roleMay('karigar', op), op).toBe(false);
      expect(refusalFor(op), op).toBe('A karigar can only work on their own jobs.');
    }
  });
  it('EP-19: the shop floor sends and reads jobs; accept, start and ready are open to every role (decision 3b)', () => {
    for (const op of ['createOrderCopyAndJob', 'readJob', 'readSuggestedGold']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(true);
      expect(roleMay('karigar', op), op).toBe(false);
      expect(refusalFor(op), op).toBe('A karigar can only work on their own jobs.');
    }
    for (const op of JOB_STEP_OPS) {
      for (const role of ROLE_IDS) expect(roleMay(role, op), `${role} ${op}`).toBe(true);
      expect(PLANNED_OPERATIONS as readonly string[], op).not.toContain(op);
    }
    expect(PLANNED_OPERATIONS as readonly string[]).not.toContain('createOrderCopyAndJob');
    expect(PLANNED_OPERATIONS as readonly string[]).not.toContain('handOver');
  });
  it('EP-27: the scrap decisions are ported out of PLANNED_OPERATIONS; the owner alone decides and reads the queues, a karigar is refused', () => {
    for (const op of ['ownerScrap', 'ownerDeclineScrap', 'listPendingScrapRequests', 'listAgedPieces']) {
      expect(PLANNED_OPERATIONS as readonly string[], op).not.toContain(op);
      expect(roleMay('owner', op), `owner ${op}`).toBe(true);
      expect(roleMay('staff', op), `staff ${op}`).toBe(false);
      expect(roleMay('karigar', op), `karigar ${op}`).toBe(false);
    }
    expect(refusalFor('ownerScrap')).toBe('Only the owner can mark a piece as scrap.');
    expect(refusalFor('ownerDeclineScrap')).toBe('Only the owner can decline a scrap request.');
    expect(refusalFor('listAgedPieces')).toBe('Only the owner can see the pieces sitting too long.');
    expect(refusalFor('listPendingScrapRequests')).toBe('Only the owner can see the scrap requests waiting for him.');
  });
  it('EP-21: the shop floor records arrivals and reads parcels; a karigar is refused', () => {
    for (const op of ['recordParcelArrival', 'addParcelWeighings', 'removeParcelWeighing', 'recordParcelTagWeight', 'listParcels', 'readParcel']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(true);
      expect(roleMay('karigar', op), op).toBe(false);
      expect(refusalFor(op), op).toBe('A karigar can only work on their own jobs.');
      expect(PLANNED_OPERATIONS as readonly string[], op).not.toContain(op);
    }
  });
  it('EP-25: the shop floor proposes edits and reads one proposal and a piece\'s history; the owner alone lists, refuses, agrees and applies', () => {
    for (const op of ['proposeEdit', 'readEditProposal', 'listPieceEditHistory']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(true);
      expect(roleMay('karigar', op), op).toBe(false);
      expect(refusalFor(op), op).toBe('A karigar can only work on their own jobs.');
    }
    for (const op of ['listEditProposals', 'refuseEdit', 'ownerAgreeEdit', 'applyEdit']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(false);
      expect(roleMay('karigar', op), op).toBe(false);
    }
    expect(refusalFor('listEditProposals')).toBe('Only the owner can see the edits waiting for him.');
    expect(refusalFor('refuseEdit')).toBe('Only the owner can refuse an edit.');
    expect(refusalFor('ownerAgreeEdit')).toBe('Only the owner can approve a tag edit.');
    expect(refusalFor('applyEdit')).toBe('Only the owner can apply an edit.');
    for (const op of [
      'proposeEdit',
      'refuseEdit',
      'listEditProposals',
      'readEditProposal',
      'listPieceEditHistory',
      'ownerAgreeEdit',
      'applyEdit',
    ]) {
      expect(PLANNED_OPERATIONS as readonly string[], op).not.toContain(op);
    }
  });
  it('EP-23: the shop floor releases and reads the verdict; only the owner clears a stop or reads the recent gaps', () => {
    for (const op of ['releaseParcel', 'readParcelVerdict']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(true);
      expect(roleMay('karigar', op), op).toBe(false);
    }
    for (const op of ['ownerSendBack', 'ownerRecheckTag', 'ownerAcceptLoss', 'readKarigarRecentGaps']) {
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(false);
      expect(roleMay('karigar', op), op).toBe(false);
    }
    for (const op of ['releaseParcel', 'ownerSendBack', 'ownerRecheckTag', 'ownerAcceptLoss']) {
      expect(PLANNED_OPERATIONS as readonly string[], op).not.toContain(op);
      expect(Object.hasOwn(contract, op), op).toBe(true);
    }
    expect(refusalFor('ownerSendBack')).toBe('Only the owner can send a parcel back.');
    expect(refusalFor('readKarigarRecentGaps')).toBe("Only the owner can see a karigar's recent gaps.");
  });
  it('AC5: every contract operation has a rule', () => {
    for (const op of Object.keys(contract)) expect(Object.hasOwn(OPERATION_RULES, op), `${op} has no rule`).toBe(true);
  });

  it('gives every planned operation a rule', () => {
    for (const op of PLANNED_OPERATIONS) expect(Object.hasOwn(OPERATION_RULES, op), `${op} has no rule`).toBe(true);
  });

  it('refuses an operation without a rule for every role (deny by default)', () => {
    for (const role of ROLE_IDS) {
      expect(roleMay(role, 'noSuchOp')).toBe(false);
      expect(roleMay(role, 'toString')).toBe(false);
    }
    expect(refusalFor('noSuchOp')).toBe('You are not allowed to do this.');
  });

  it('lets every role raise a problem', () => {
    for (const role of ROLE_IDS) {
      expect(ROLE_PERMISSIONS[role], role).toContain('raiseProblem');
      expect(roleMay(role, 'raiseProblem')).toBe(true);
    }
  });

  it('EP-24-S8: every role may call the two problem reads (the handler scopes them); clearProblem is a contract operation now', () => {
    for (const role of ROLE_IDS) {
      expect(roleMay(role, 'listOpenProblems'), role).toBe(true);
      expect(roleMay(role, 'readProblemsOn'), role).toBe(true);
    }
    expect(Object.hasOwn(contract, 'clearProblem')).toBe(true);
    expect(PLANNED_OPERATIONS as readonly string[]).not.toContain('clearProblem');
  });
  it('lets only the owner clear a problem', () => {
    expect(roleMay('owner', 'clearProblem')).toBe(true);
    expect(roleMay('staff', 'clearProblem')).toBe(false);
    expect(roleMay('karigar', 'clearProblem')).toBe(false);
    expect(refusalFor('clearProblem')).toBe('Only the owner can clear a problem.');
  });

  it('lets only the owner call each owner-only prototype operation, and every role raise a problem (EP-40-S4 AC5, AC6)', () => {
    for (const op of [
      'clearMismatch',
      'ownerSendBack',
      'ownerRecheckTag',
      'ownerAcceptLoss',
      'clearProblem',
      'ownerAgreeEdit',
      'applyEdit',
      'refuseEdit',
      'ownerScrap',
      'ownerDeclineScrap',
      'onboardStaff',
      'onboardKarigar',
      'upsertScale',
    ] as const) {
      expect(roleMay('owner', op), `owner ${op}`).toBe(true);
      expect(roleMay('staff', op), `staff ${op}`).toBe(false);
      expect(roleMay('karigar', op), `karigar ${op}`).toBe(false);
    }
  });
  it('EP-13: staff and owner read the shop rules; only the owner changes them or reads their history', () => {
    expect(roleMay('staff', 'readSettings')).toBe(true);
    expect(roleMay('owner', 'readSettings')).toBe(true);
    expect(roleMay('karigar', 'readSettings')).toBe(false);
    expect(refusalFor('readSettings')).toBe('Only the owner and staff can read the shop rules.');
    for (const op of ['setSetting', 'setLeadTimer']) expect(refusalFor(op), op).toBe('Only the owner can change the shop rules.');
    expect(refusalFor('listSettingChanges')).toBe('Only the owner can see the history of the shop rules.');
  });

  it('answers each refusal with its sentence', () => {
    expect(refusalFor('clearMismatch')).toBe('Only the owner can clear a mismatch.');
    expect(refusalFor('createUser')).toBe('Only the owner can add staff or change a role.');
    for (const op of ['onboardKarigar', 'updateKarigarDetails', 'updateKarigarWastage', 'updateKarigarStatus']) {
      expect(refusalFor(op)).toBe('Only the owner can add a karigar or change their wastage allowance.');
    }
    expect(refusalFor('listJobRuns')).toBe('Only the owner can see and retry job runs.');
    expect(refusalFor('markLeadLost')).toBe('A karigar can only work on their own jobs.');
    expect(refusalFor('listMyJobs')).toBe('Only a karigar can do this, on their own job.');
  });

  it('keeps roleMay, permissionsFor and the rules in step', () => {
    for (const role of ROLE_IDS) {
      expect(permissionsFor(role)).toBe(ROLE_PERMISSIONS[role]);
      for (const op of Object.keys(OPERATION_RULES)) {
        expect(roleMay(role, op), `${role} ${op}`).toBe(ROLE_PERMISSIONS[role].includes(op as never));
      }
    }
  });

  it('marks every sign-in operation as public or signed-in, and nothing else', () => {
    expect(Object.keys(AUTH_OPERATION_ACCESS).sort()).toEqual(Object.keys(authContract).sort());
    expect(AUTH_OPERATION_ACCESS.readCurrentSession).toBe('signed_in');
    expect(AUTH_OPERATION_ACCESS.signOut).toBe('signed_in');
    expect(AUTH_OPERATION_ACCESS.signIn).toBe('public');
  });

  it('EP-05-S9: every owner may manage users; staff and karigar are refused with the owner-only sentence', () => {
    for (const op of ['createUser', 'updateUserRole', 'deactivateUser', 'reactivateUser', 'listUsers']) {
      expect(roleMay('owner', op), `owner ${op}`).toBe(true);
      expect(roleMay('staff', op), `staff ${op}`).toBe(false);
      expect(roleMay('karigar', op), `karigar ${op}`).toBe(false);
    }
    for (const op of ['createUser', 'updateUserRole', 'deactivateUser', 'reactivateUser']) {
      expect(refusalFor(op), op).toBe(USER_MESSAGES.ownerOnlyUsers);
    }
  });
  it('EP-05-S9: the shop may have several owners, so no "already has an owner" sentence exists', () => {
    expect(USER_MESSAGES).not.toHaveProperty('shopHasOwner');
    expect(USER_MESSAGES.shopNeedsOwner).toBe('The shop needs its owner.');
    expect(ROLE_INFO.find((r) => r.id === 'owner')?.can).toContain('Add staff, karigars and other owners, change the rules and scales');
  });
  it('describes each role once', () => {
    expect(ROLE_INFO.map((r) => r.id).sort()).toEqual(['karigar', 'owner', 'staff']);
  });
});
