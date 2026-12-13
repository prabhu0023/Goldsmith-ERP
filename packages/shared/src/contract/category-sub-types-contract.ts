/**
 * Category sub-types (EP-15): the owner's "Light", "Exclusive" and "Kundan" under a category such
 * as Nakas. `listSubTypes` gives a picker the sub-types (an entry's `id` is its code, "SUB-002");
 * the owner adds one with `createSubType` and renames, moves within its category, retires or
 * reactivates one with `updateSubType`. Both writes are owner only and write an audit entry.
 */
import { z } from 'zod';
import { categoryCode, createdResult, okResult, subTypeCode } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
export const categorySubType = z.object({
  id: z.string(),
  /** The category it belongs to, by code ("CAT-004"). */
  categoryId: z.string(),
  name: z.string(),
  status: z.enum(['active', 'retired']),
  sortOrder: z.number().int(),
  version: z.number().int(),
});
const version = z.number().int().min(1);
export const categorySubTypeOperations = {
  /** Active sub-types in category and sort order; `categoryId` limits it to one category, `includeRetired` adds retired ones. */
  listSubTypes: defineOperation({
    name: 'listSubTypes',
    kind: 'read',
    input: z.object({ categoryId: categoryCode.optional(), includeRetired: z.boolean().optional() }),
    result: z.object({ ok: z.literal(true), entries: z.array(categorySubType) }),
    errors: ERROR_CODES,
  }),
  /** Owner only. Adds a sub-type to a category, active and last in that category; the new code is returned. */
  createSubType: defineOperation({
    name: 'createSubType',
    kind: 'create',
    input: z.object({ categoryId: categoryCode, name: z.string() }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /**
   * Owner only, with the version read. A key left out keeps its value: `name` renames, `status`
   * retires or reactivates, `position` (1 is first, within its category) moves it. Saving what is
   * stored changes nothing and writes no entry.
   */
  updateSubType: defineOperation({
    name: 'updateSubType',
    kind: 'command',
    input: z.object({
      subTypeId: subTypeCode,
      version,
      name: z.string().optional(),
      status: z.enum(['active', 'retired']).optional(),
      position: z.number().int().optional(),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
} as const;
