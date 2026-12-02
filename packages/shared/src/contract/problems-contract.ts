/**
 * Stop the line (EP-24). One raise operation for a parcel, a job or a piece: `targetId` is the
 * parcel code (BATCH-2026-044), the job code (MO-2026-118) or the tag number (TAG-8802). Anyone
 * may raise; a karigar only on their own job.
 */
import { z } from 'zod';
import { PROBLEM_TARGET_KINDS } from '../domain/problems.js';
import { createdResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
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
      targetKind: z.enum(PROBLEM_TARGET_KINDS),
      targetId: z.string().trim().min(1).max(64),
      text: z.string().max(1000),
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
} as const;
