/**
 * The scale registry operations (EP-14-S1, S9, S10): the picker list, the caller's remembered
 * scale for the session and the server-side match ceiling. `scaleId` is the scale code
 * ("SC-BENCH"); the shop never comes from the client. Readability and capacity are integers of
 * 0.0001 g with their four-decimal gram strings beside them. Changing a scale is EP-14-S3 to S8
 * (`upsertScale` stays planned).
 */
import { z } from 'zod';
import { okResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

const scaleId = z.string().trim().min(1);

/** One scale as the picker and the registry list show it. */
const scaleItem = z.object({
  id: z.string(),
  name: z.string(),
  readabilityUnits: z.number().int(),
  readabilityG: z.string(),
  capacityUnits: z.number().int(),
  capacityG: z.string(),
  status: z.enum(['active', 'retired']),
  counterKey: z.string().nullable(),
  version: z.number().int(),
});

/** The ceiling, held as a whole count of 0.00005 g half-steps (G10). */
const ceiling = z.object({
  halfSteps: z.number().int(),
  ceilingG: z.string(),
  weighings: z.number().int(),
  line: z.string(),
  rows: z.array(
    z.object({
      scaleId: z.string(),
      name: z.string(),
      readabilityG: z.string(),
      halfStepG: z.string(),
      count: z.number().int(),
      halfSteps: z.number().int(),
    }),
  ),
});

export const scaleOperations = {
  /** Active scales in name order; `includeRetired` adds the retired ones. */
  listScales: defineOperation({
    name: 'listScales',
    kind: 'list',
    input: z.object({ ...pageInput, includeRetired: z.boolean().optional() }),
    result: pageResult(scaleItem),
    errors: ERROR_CODES,
  }),
  /** The scale the caller picked last, while the session that picked it is live and the scale active. */
  readMyLastScale: defineOperation({
    name: 'readMyLastScale',
    kind: 'read',
    input: z.object({}),
    result: z.object({ ok: z.literal(true), scaleId: z.string().nullable() }),
    errors: ERROR_CODES,
  }),
  setMyLastScale: defineOperation({
    name: 'setMyLastScale',
    kind: 'command',
    input: z.object({ scaleId }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** Σ ½ × readability over the weighings, from the registry (FR-14-9). */
  computeCeiling: defineOperation({
    name: 'computeCeiling',
    kind: 'read',
    input: z.object({ weighings: z.array(z.object({ scaleId })).max(5000) }),
    result: z.object({ ok: z.literal(true), ceiling }),
    errors: ERROR_CODES,
  }),
} as const;
