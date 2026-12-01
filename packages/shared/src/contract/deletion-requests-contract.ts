/**
 * The deletion request operations (EP-39-S7, S8). Spread into `contract`, so they go through
 * `POST /api/ops/:operation` and the central permission check like every other operation. Staff
 * and the owner record a customer's request and list them; only the owner decides one. An
 * approved request is carried out by the deletion-run job (EP-39-S9). `customerId` is the customer
 * code ("CU-009") and `requestId` the request code ("DR-001"); the uuids stay inside the server.
 */
import { z } from 'zod';
import { createdResult, okResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
/** How a request reached the shop; in person at the counter is the only way in v1. */
export const DELETION_RECEIVED_VIA = ['counter'] as const;
export const DELETION_REQUEST_STATUSES = ['open', 'approved', 'refused', 'done'] as const;
export const DELETION_DECISIONS = ['approve', 'refuse'] as const;
export type DeletionRequestStatus = (typeof DELETION_REQUEST_STATUSES)[number];
/** The sentences the server answers with. */
export const DELETION_REQUEST_MESSAGES = {
  alreadyOpen: 'A deletion request is already open for this customer.',
  reason: 'Give a reason.',
  alreadyDecided: 'This deletion request was already decided.',
} as const;
/** What a finished run erased: the record kinds and counts, and the customer fields cleared. */
const deletionScope = z.object({
  customer: z.number().int(),
  leads: z.number().int(),
  files: z.number().int(),
  erasedFields: z.array(z.string()),
});
export type DeletionScope = z.output<typeof deletionScope>;
export const deletionRequestOperations = {
  createDeletionRequest: defineOperation({
    name: 'createDeletionRequest',
    kind: 'create',
    input: z.object({ customerId: z.string().trim().min(1), receivedVia: z.enum(DELETION_RECEIVED_VIA) }).strict(),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /** Newest first by the time received; filtered by status or customer when given. */
  listDeletionRequests: defineOperation({
    name: 'listDeletionRequests',
    kind: 'list',
    input: z.object({
      ...pageInput,
      status: z.enum(DELETION_REQUEST_STATUSES).optional(),
      customerId: z.string().trim().min(1).optional(),
    }),
    result: pageResult(
      z.object({
        id: z.string(),
        customerId: z.string(),
        /** "Erased customer" once the run has finished. */
        customerName: z.string(),
        status: z.enum(DELETION_REQUEST_STATUSES),
        receivedVia: z.enum(DELETION_RECEIVED_VIA),
        receivedAt: z.string(),
        receivedAtLocal: z.string(),
        /** Names of the staff member or owner; null for a user no longer found. */
        recordedBy: z.string().nullable(),
        decidedBy: z.string().nullable(),
        decidedAt: z.string().nullable(),
        reason: z.string().nullable(),
        completedAt: z.string().nullable(),
        scope: deletionScope.nullable(),
        version: z.number().int(),
      }),
    ),
    errors: ERROR_CODES,
  }),
  decideDeletionRequest: defineOperation({
    name: 'decideDeletionRequest',
    kind: 'command',
    input: z.object({
      requestId: z.string().trim().min(1),
      version: z.number().int().min(1),
      decision: z.enum(DELETION_DECISIONS),
      /** Empty is refused by the handler with "Give a reason.". */
      reason: z.string().trim().max(200),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
} as const;
