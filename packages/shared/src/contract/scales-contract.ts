/**
 * The scale registry operations (EP-14-S1, S3 to S7, S9, S10): the picker list, the owner's
 * register, edit and retire, the caller's remembered scale for the session and the server-side
 * match ceiling. `scaleId` is the scale code ("SC-BENCH"); the shop never comes from the client.
 * Readability and capacity are integers of 0.0001 g with their four-decimal gram strings beside
 * them. The owner types them as grams text (`readability`, `capacity`, "0.001", "200") and the
 * server parses them, so an empty or zero field gets the scale's own sentence (SCALE_MESSAGES).
 * `updateScaleAssignment` (S8) names the counter a scale sits at as the owner typed it, or null.
 * `upsertScale` stays planned: it is the prototype's name.
 */
import { z } from 'zod';
import { createdResult, okResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

const scaleId = z.string().trim().min(1);
const version = z.number().int().min(1);
/** The fields the owner types, the same for register and edit; length caps only bound the input. */
const scaleFields = {
  name: z.string().max(200),
  readability: z.string().max(40),
  capacity: z.string().max(40),
};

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
  /** Owner only: register a scale; answers the new scale code. */
  createScale: defineOperation({
    name: 'createScale',
    kind: 'create',
    input: z.object(scaleFields).strict(),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /** Owner only: change the name, smallest step or heaviest load, with the version read. */
  updateScale: defineOperation({
    name: 'updateScale',
    kind: 'command',
    input: z.object({ scaleId, version, ...scaleFields }).strict(),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** Owner only: retire a scale that no open parcel uses, or reactivate a retired one. */
  updateScaleStatus: defineOperation({
    name: 'updateScaleStatus',
    kind: 'command',
    input: z.object({ scaleId, version, status: z.enum(['active', 'retired']) }).strict(),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** Owner only: say which counter a scale sits at, or clear it with null (EP-14-S8). */
  updateScaleAssignment: defineOperation({
    name: 'updateScaleAssignment',
    kind: 'command',
    input: z.object({ scaleId, version, counterKey: z.string().max(200).nullable() }).strict(),
    result: okResult,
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
