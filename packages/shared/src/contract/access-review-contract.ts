/**
 * The access review operations (EP-39-S12). Spread into `contract`, so they go through
 * `POST /api/ops/:operation` and the central permission check like every other operation. Only the
 * owner reads the review and marks it done; deactivating a user from the review uses the existing
 * `deactivateUser` operation. `reviewedUserIds` are user uuids, as in the user operations.
 */
import { z } from 'zod';
import { okResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

/** The sentences the server answers with. */
export const ACCESS_REVIEW_MESSAGES = {
  unknownUser: 'Review only users of this shop.',
} as const;

export const accessReviewOperations = {
  /** Every user not deactivated, by name, with the last sign-in (null = never signed in). */
  readAccessReview: defineOperation({
    name: 'readAccessReview',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      /** When the open review is due; null before the reminder job's first run. */
      dueAt: z.string().nullable(),
      dueAtLocal: z.string().nullable(),
      /** When the last review was marked done; null when none was. */
      lastDoneAt: z.string().nullable(),
      users: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          role: z.enum(['owner', 'staff', 'karigar']),
          status: z.string(),
          createdAt: z.string(),
          lastSignInAt: z.string().nullable(),
          lastSignInLocal: z.string().nullable(),
          version: z.number().int(),
        }),
      ),
    }),
    errors: ERROR_CODES,
  }),
  /** Mark the review done for the users the owner went through; the next one is due an interval later. */
  recordAccessReview: defineOperation({
    name: 'recordAccessReview',
    kind: 'command',
    input: z.object({ reviewedUserIds: z.array(z.uuid()).min(1) }),
    result: okResult,
    errors: ERROR_CODES,
  }),
} as const;
