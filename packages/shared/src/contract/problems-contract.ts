/**
 * Stop the line (EP-24). One raise operation for a parcel, a job or a piece: `targetId` is the
 * parcel code (BATCH-2026-044), the job code (MO-2026-118) or the tag number (TAG-8802). Anyone
 * may raise; a karigar only on their own job. Only the owner clears. The two reads are scoped by
 * role in the handler: the owner sees every problem, staff those on parcels and pieces, a karigar
 * those on his own jobs (S8).
 */
import { z } from 'zod';
import { PROBLEM_TARGET_KINDS } from '../domain/problems.js';
import { createdResult, okResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const targetKind = z.enum(PROBLEM_TARGET_KINDS);
/**
 * One open problem as the owner's card and the banners show it (S8). `raisedAt` is UTC (ISO);
 * screens show it in Asia/Kolkata. `title` is the card title (problemCardTitle). Older rows may
 * lack the raiser's name or role.
 */
export const problemView = z.object({
  id: z.string(),
  targetKind,
  targetId: z.string(),
  text: z.string(),
  raisedByName: z.string().nullable(),
  raisedByRole: z.enum(['owner', 'staff', 'karigar']).nullable(),
  raisedAt: z.string(),
  title: z.string(),
});
export const problemOperations = {
  /**
   * Raise a problem (EP-20-S8, EP-24-S3 to S7): the problem (PR-NNN) is stored open and the
   * target stops until the owner clears it. `id` is the problem code. The text is trimmed and
   * needs at least 3 characters.
   */
  raiseProblem: defineOperation({
    name: 'raiseProblem',
    kind: 'create',
    input: z.object({
      targetKind,
      targetId: z.string().trim().min(1).max(64),
      text: z.string().max(1000),
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /**
   * Clear a problem (EP-24-S9, S10): owner only. The problem is marked cleared; when it was the
   * last open one on its target, the target goes back to where it was (a piece to its previous
   * state, a job unstopped, a parcel re-evaluated). Clearing a cleared problem changes nothing.
   */
  clearProblem: defineOperation({
    name: 'clearProblem',
    kind: 'command',
    input: z.object({ problemId: z.string().trim().min(1).max(32) }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** The open problems the caller may see, oldest first, cursor paged (S8 AC1 to AC3, AC5). */
  listOpenProblems: defineOperation({
    name: 'listOpenProblems',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(problemView),
    errors: ERROR_CODES,
  }),
  /** The open problems on one parcel, job or piece, oldest first (the banners, S8 AC4). */
  readProblemsOn: defineOperation({
    name: 'readProblemsOn',
    kind: 'read',
    input: z.object({ targetKind, targetId: z.string().trim().min(1).max(64) }),
    result: z.object({ ok: z.literal(true), problems: z.array(problemView) }),
    errors: ERROR_CODES,
  }),
} as const;
