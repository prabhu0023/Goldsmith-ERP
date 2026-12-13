/**
 * Reference data operations (EP-15-S1, S3, S6, S8). `listReference` gives every picker its words
 * from one server list; an entry's `id` is its code ("PUR-002"). `reserveTagNumber` hands out the
 * next tag number in the decided format; `checkHuid` runs the HUID format and uniqueness check.
 * The owner adds an entry with `createReferenceEntry` and renames, moves, retires or reactivates
 * one with `updateReferenceEntry` (S3); both are owner only and write an audit entry (S12).
 */
import { z } from 'zod';
import { REFERENCE_LISTS } from '../domain/reference-data.js';
import { caratsField, createdResult, inclusionTypeCode, okResult, weightG } from './contract-fields.js';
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
  /** Inclusion types only: the slip marks it with a circled K; the tag page shows it for Kundan pieces only. */
  kundanOnly: z.boolean().optional(),
});
const version = z.number().int().min(1);
/**
 * One itemised inclusion of a piece (EP-15-S9), as a tag save will send it: the inclusion type by
 * code, the words the karigar wrote ("Emerald"), the gram figure and, for a type weighed in
 * carats, the carat figure typed beside it. The server converts nothing: both are typed.
 */
export const inclusionRowInput = z.object({
  inclusionTypeId: inclusionTypeCode,
  label: z.string(),
  weightG,
  carats: caratsField.optional(),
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
  /**
   * Owner only. Adds an entry, active and last in the list; the new code is returned. A purity
   * needs `fineness`, an inclusion type `unit`. The name is `label` for a purity.
   */
  createReferenceEntry: defineOperation({
    name: 'createReferenceEntry',
    kind: 'create',
    input: z.object({
      list: z.enum(REFERENCE_LISTS),
      name: z.string(),
      fineness: z.number().optional(),
      unit: z.enum(['g', 'ct']).optional(),
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /**
   * Owner only, with the version read. A key left out keeps its value: `name` renames, `status`
   * retires or reactivates, `position` (1 is first, among every entry) moves the entry. Saving
   * what is stored changes nothing and writes no entry.
   */
  updateReferenceEntry: defineOperation({
    name: 'updateReferenceEntry',
    kind: 'command',
    input: z.object({
      list: z.enum(REFERENCE_LISTS),
      entryId: z.string().trim().min(1),
      version,
      name: z.string().optional(),
      status: z.enum(['active', 'retired']).optional(),
      position: z.number().int().optional(),
    }),
    result: okResult,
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
