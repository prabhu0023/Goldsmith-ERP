/**
 * The parcel intake operations (EP-21). `parcelId` is the parcel code (BATCH-2026-044), `karigarId`
 * the karigar code, `scaleId` the scale code (SC-BENCH) and `kindId` the category code (CAT-001).
 * A tray crosses as its 1-based number (`trayNo`), never as a uuid. Weights cross as four-decimal
 * gram strings and reach the handler as integer units of 0.0001 g. No input holds who or when:
 * the server sets both. The empty scale, the empty lists and a zero gross pass the schema so the
 * handler answers with the story's sentence (PARCEL_MESSAGES).
 */
import { z } from 'zod';
import { categoryCode, createdResult, okResult, pageInput, pageResult, weightG } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const parcelCode = z.string().trim().min(1).max(64);
const karigarCode = z.string().trim().min(1).max(64);
const version = z.number().int().min(1);
const entryRef = z.object({ id: z.string(), name: z.string() });
const parcelStatus = z.enum(['open', 'stopped', 'released']);
const stage = z.union([z.literal(1), z.literal(2), z.literal(3)]);
/** One reading: the whole parcel, or one tray. Labels and positions are the server's. */
const weighingInput = z.object({
  scaleId: z.string().trim().max(64),
  grossG: weightG,
  stoneG: weightG,
});
/** The weighings of one request; the only cap is the ceiling's 5000-weighing limit (Q5c, FU-EP21-06). */
const weighingsInput = z.array(weighingInput).max(5000);
const manifestInput = z.array(z.object({ kindId: categoryCode, count: z.number().int().min(1) })).max(500);
/** One row of the parcels-in list (EP-21-S10). */
export const parcelListItem = z.object({
  id: z.string(),
  karigar: entryRef,
  /** The job code, or null for a parcel received with no job (S4). */
  jobId: z.string().nullable(),
  poRef: z.string().nullable(),
  /** UTC ISO time. */
  arrivedAt: z.string().nullable(),
  stage,
  status: parcelStatus,
  tagged: z.number().int(),
  expected: z.number().int(),
  /** UTC ISO time of the oldest draft piece, else null (S10 AC2). */
  oldestDraftAt: z.string().nullable(),
  version: z.number().int(),
});
const weightTriple = { grossG: z.string(), stoneG: z.string(), netG: z.string() };
/** One parcel as the arrival, tag and check screens read it. */
export const parcelDetail = z.object({
  id: z.string(),
  karigar: entryRef,
  jobId: z.string().nullable(),
  poRef: z.string().nullable(),
  arrivedAt: z.string().nullable(),
  stage,
  status: parcelStatus,
  resolution: z.enum(['sent_back', 'rechecking', 'loss_accepted']).nullable(),
  /** The tag number of the piece the owner asked to re-check, else null. */
  recheckTagNo: z.string().nullable(),
  weighings: z.array(z.object({ trayNo: z.number().int(), label: z.string(), scaleId: z.string().nullable(), ...weightTriple })),
  totals: z.object(weightTriple),
  manifest: z.array(
    z.object({ kindId: z.string().nullable(), kind: z.string(), count: z.number().int(), tagged: z.number().int(), left: z.number().int() }),
  ),
  pieces: z.array(
    z.object({
      tagNo: z.string(),
      /** 1-based, in tagging order. */
      itemNo: z.number().int(),
      name: z.string(),
      kindId: z.string().nullable(),
      kind: z.string().nullable(),
      purityId: z.string().nullable(),
      styleId: z.string().nullable(),
      collection: z.string().nullable(),
      size: z.string().nullable(),
      huid: z.string().nullable(),
      stoneCount: z.number().int().nullable(),
      ...weightTriple,
      scaleId: z.string().nullable(),
      trayNo: z.number().int().nullable(),
      taggedByName: z.string().nullable(),
      taggedAt: z.string().nullable(),
      checked: z.boolean(),
      retag: z.object({ byName: z.string(), at: z.string(), reason: z.string().nullable() }).nullable(),
      photoFileIds: z.array(z.string()),
      version: z.number().int(),
    }),
  ),
  progress: z.object({ tagged: z.number().int(), expected: z.number().int(), checked: z.number().int() }),
  /** Net gold of the pieces tagged so far (S6 AC4). */
  netSoFarG: z.string(),
  version: z.number().int(),
});
export const parcelOperations = {
  /** Open and stopped parcels, newest arrival first, cursor paged (EP-21-S10). */
  listParcels: defineOperation({
    name: 'listParcels',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(parcelListItem),
    errors: ERROR_CODES,
  }),
  /** One parcel with its weighings, manifest, pieces and progress. */
  readParcel: defineOperation({
    name: 'readParcel',
    kind: 'read',
    input: z.object({ parcelId: parcelCode }),
    result: z.object({ ok: z.literal(true), parcel: parcelDetail }),
    errors: ERROR_CODES,
  }),
  /**
   * Weigh a parcel and list what is in it (S2, S3). With `parcelId` (and its `version`) it records
   * the arrival of a handed-over parcel; without it, it receives a parcel with no job from
   * `karigarId` and `poRef` (S4). `id` is the parcel code. A create, so the Idempotency-Key covers
   * a repeat.
   */
  recordParcelArrival: defineOperation({
    name: 'recordParcelArrival',
    kind: 'create',
    input: z.object({
      parcelId: parcelCode.optional(),
      version: version.optional(),
      karigarId: karigarCode.optional(),
      poRef: z.string().trim().max(40).optional(),
      weighings: weighingsInput,
      manifest: manifestInput,
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /** Add trays to a weighed parcel before any tag is saved (S3 AC4). */
  addParcelWeighings: defineOperation({
    name: 'addParcelWeighings',
    kind: 'command',
    input: z.object({ parcelId: parcelCode, version, weighings: weighingsInput }),
    result: okResult,
    errors: ERROR_CODES,
  }),
} as const;
