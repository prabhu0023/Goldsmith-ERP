/**
 * The user operations (EP-05) and the karigar's own-job reads (EP-05-S3). Spread into `contract`,
 * so they go through `POST /api/ops/:operation` and the central permission check like every
 * other operation. `userId` is the user's uuid; `karigarId` is the karigar code ("KG-04").
 */
import { z } from 'zod';
import { TEAM_IDS } from '../domain/teams.js';
import { phoneField } from './auth-contract.js';
import { createdResult, okResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

/** The sentences the user operations answer with. */
export const USER_MESSAGES = {
  ownerOnlyUsers: 'Only the owner can add staff or change a role.',
  shopNeedsOwner: 'The shop needs its owner.',
  linkFirst: 'Link this user to a karigar record first.',
  karigarTaken: 'This karigar already has an account.',
  onlyKarigarLinks: 'Only a karigar user can be linked to a karigar record.',
  alreadyDeactivated: 'This user is already deactivated.',
  alreadyActive: 'This user is already active.',
  phoneTaken: 'Another user already signs in with this phone number.',
  notPending: 'This user has already activated their account.',
  resendDeactivated: 'This user is deactivated. Reactivate them before resending the activation link.',
  qcStaffOnly: 'Only a staff member can be set to do the QC check. The owner always can.',
} as const;

const userId = z.uuid();
const version = z.number().int().min(1);
const name = z.string().trim().min(1);
const role = z.enum(['owner', 'staff', 'karigar']);
const karigarId = z.string().trim().min(1);

/**
 * One karigar job as its karigar sees it: the bench fields and the targets the piece must meet
 * (EP-19-S5), no customer, lead, price or gold-issued figure.
 */
export const myJob = z.object({
  code: z.string(),
  title: z.string().nullable(),
  style: z.string().nullable(),
  qty: z.number().int().nullable(),
  purity: z.string().nullable(),
  status: z.enum(['sent', 'accepted', 'on_bench', 'ready', 'handed_over']),
  /** Shop dates (YYYY-MM-DD), as the desk reads them. */
  dueDate: z.string().nullable(),
  confirmedDate: z.string().nullable(),
  stopped: z.boolean(),
  /** When the job was cancelled (decision 2a), else null. A cancelled job keeps the status it had. */
  cancelledAt: z.string().nullable(),
  referenceImageKey: z.string().nullable(),
  /** The order copy's brief, or null for a job without one. */
  brief: z.string().nullable(),
  /** Four-decimal grams ("80.0000"). */
  targetGrossG: z.string(),
  targetNetG: z.string(),
  toleranceG: z.string(),
  /** The confirmed date, else the due date, as a shop date (YYYY-MM-DD). */
  agreedDate: z.string().nullable(),
  overdueDays: z.number().int(),
  /** The karigar's latest note to the desk, else null. */
  benchNote: z.string().nullable(),
  version: z.number().int(),
});

export const userOperations = {
  createUser: defineOperation({
    name: 'createUser',
    kind: 'create',
    input: z.object({
      name,
      phone: phoneField,
      email: z.email(),
      role,
      karigarId: karigarId.optional(),
      /** Switch QC on for a new staff member (staff only); off when left out. */
      canQc: z.boolean().optional(),
      /** The teams of a new staff member (staff only); none when left out. */
      teams: z.array(z.enum(TEAM_IDS)).optional(),
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  resendActivation: defineOperation({
    name: 'resendActivation',
    kind: 'command',
    input: z.object({ userId }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  updateUserProfile: defineOperation({
    name: 'updateUserProfile',
    kind: 'command',
    input: z.object({ userId, version, name, phone: phoneField, email: z.email() }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  updateUserRole: defineOperation({
    name: 'updateUserRole',
    kind: 'command',
    input: z.object({ userId, version, role, karigarId: karigarId.optional() }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** The owner switches the QC check on or off for a staff member (not a role: they stay staff). */
  setUserQc: defineOperation({
    name: 'setUserQc',
    kind: 'command',
    input: z.object({ userId, version, canQc: z.boolean() }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** The owner sets the teams of a staff member (several allowed; not a role: they stay staff). */
  setUserTeams: defineOperation({
    name: 'setUserTeams',
    kind: 'command',
    input: z.object({ userId, version, teams: z.array(z.enum(TEAM_IDS)) }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  deactivateUser: defineOperation({
    name: 'deactivateUser',
    kind: 'command',
    input: z.object({ userId, version, reason: z.string().trim().max(200).optional() }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  reactivateUser: defineOperation({
    name: 'reactivateUser',
    kind: 'command',
    input: z.object({ userId, version }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  unlockUser: defineOperation({
    name: 'unlockUser',
    kind: 'command',
    input: z.object({ userId }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  linkKarigar: defineOperation({
    name: 'linkKarigar',
    kind: 'command',
    input: z.object({ userId, version, karigarId }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  listUsers: defineOperation({
    name: 'listUsers',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(
      z.object({
        id: z.string(),
        name: z.string(),
        phone: z.string(),
        email: z.string(),
        role,
        status: z.enum(['pending_activation', 'active', 'deactivated']),
        karigarId: z.string().nullable(),
        /** Whether this staff member does the QC check (always false for the owner and karigars). */
        canQc: z.boolean(),
        /** The teams of this staff member (always empty for the owner and karigars). */
        teams: z.array(z.enum(TEAM_IDS)),
        lockedUntil: z.string().nullable(),
        lockedUntilLocal: z.string().nullable(),
        version: z.number().int(),
      }),
    ),
    errors: ERROR_CODES,
  }),
  listMyJobs: defineOperation({
    name: 'listMyJobs',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(myJob),
    errors: ERROR_CODES,
  }),
  readMyJob: defineOperation({
    name: 'readMyJob',
    kind: 'read',
    input: z.object({ jobId: z.string().trim().min(1) }),
    result: z.object({ ok: z.literal(true), job: myJob }),
    errors: ERROR_CODES,
  }),
} as const;
