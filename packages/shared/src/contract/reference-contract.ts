/**
 * Reference data operations (EP-15-S1, S6, S8). `listReference` gives every picker its words
 * from one server list; an entry's `id` is its code ("PUR-002"). `reserveTagNumber` hands out the
 * next tag number in the decided format; `checkHuid` runs the HUID format and uniqueness check.
 */
import { z } from 'zod';
import { REFERENCE_LISTS } from '../domain/reference-data.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
export const referenceEntry = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(['active', 'retired']),
  sortOrder: z.number().int(),
  version: z.number().int(),
  /** Purities only: "22K". */
  label: z.string().optional(),
  /** Purities only: parts per thousand, 916. */
  fineness: z.number().int().optional(),
  /** Inclusion types only. */
  unit: z.enum(['g', 'ct']).optional(),
});
export const referenceOperations = {
  /** Active entries in sort order; `includeRetired` adds retired ones with their status. */
  listReference: defineOperation({
    name: 'listReference',
    kind: 'read',
    input: z.object({ list: z.enum(REFERENCE_LISTS), includeRetired: z.boolean().optional() }),
    result: z.object({ ok: z.literal(true), entries: z.array(referenceEntry) }),
    errors: ERROR_CODES,
  }),
  /** The next tag number (TAG-MMYY-NNNN); a number handed out is never handed out again. */
  reserveTagNumber: defineOperation({
    name: 'reserveTagNumber',
    kind: 'command',
    input: z.object({}),
    result: z.object({ ok: z.literal(true), tagNo: z.string() }),
    errors: ERROR_CODES,
  }),
  /** The HUID trimmed and upper-cased, or null for an empty one; `tagNo` is the piece being saved. */
  checkHuid: defineOperation({
    name: 'checkHuid',
    kind: 'read',
    input: z.object({ huid: z.string(), tagNo: z.string().optional() }),
    result: z.object({ ok: z.literal(true), huid: z.string().nullable() }),
    errors: ERROR_CODES,
  }),
} as const;
