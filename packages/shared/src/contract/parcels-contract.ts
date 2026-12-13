/**
 * The parcel intake operations (EP-21). `parcelId` is the parcel code (BATCH-2026-044), `karigarId`
 * the karigar code, `scaleId` the scale code (SC-BENCH) and `kindId` the category code (CAT-001).
 * A tray crosses as its 1-based number (`trayNo`), never as a uuid. Weights cross as four-decimal
 * gram strings and reach the handler as integer units of 0.0001 g. No input holds who or when:
 * the server sets both. The empty scale, the empty lists and a zero gross pass the schema so the
 * handler answers with the story's sentence (PARCEL_MESSAGES).
 */
import { z } from 'zod';
import {
  categoryCode,
  createdResult,
  okResult,
  pageInput,
  pageResult,
  purityCode,
  styleCode,
  subTypeCode,
  weightG,
} from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { TAG_WEIGHT_UNITS } from '../domain/parcel-tag-weight.js';
import { inclusionRowInput } from './reference-contract.js';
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
/** The tag number as typed; an empty one reaches the handler, which answers "Give the piece a tag number.". */
const tagNo = z.string().trim().max(64);
/**
 * One piece's own fields (EP-21-S5, S6). The name, tag number and scale may be empty so the
 * handler answers with the story's sentence; a missing gross is a validation refusal (BR-21-1,
 * never defaulted). Photos are file ids the caller uploaded and has not attached (S7), in order.
 */
const tagFields = {
  parcelId: parcelCode,
  tagNo,
  kindId: categoryCode,
  /** Optional; one of the chosen category's sub-types. Left out clears it. */
  subTypeId: subTypeCode.optional(),
  name: z.string().trim().max(200),
  huid: z.string().trim().max(16).optional(),
  purityId: purityCode.optional(),
  styleId: styleCode.optional(),
  collection: z.string().trim().max(80).optional(),
  size: z.string().trim().max(40).optional(),
  stoneCount: z.number().int().min(0).max(100_000).optional(),
  grossG: weightG,
  /**
   * The total of every stone on the piece. With `inclusions` it must equal their sum plus `waxG`
   * (the slip's S, P, B, LS, WS/AD, C, LSB, SS, E, Un, R and wax lines); without them it is the one lump weight.
   */
  stoneG: weightG,
  /** The stones by type, one row per kind, as the karigar's slip lists them. Replaces the piece's list when sent. */
  inclusions: z.array(inclusionRowInput).max(40).optional(),
  /** The wax weight of the model (slip "Wax wt"); part of `stoneG`, so it is taken off the gross. */
  waxG: weightG.optional(),
  scaleId: z.string().trim().max(64),
  /** The 1-based tray, when the parcel was weighed in trays. */
  trayNo: z.number().int().min(1).optional(),
  photoFileIds: z.array(z.string().trim().min(1).max(64)).max(12).optional(),
  note: z.string().trim().max(500).optional(),
};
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
/** One stone line of a piece as a read gives it: the type by code and name, the words and the grams. */
export const pieceStone = z.object({ typeId: z.string(), type: z.string(), label: z.string(), weightG: z.string() });
const weightTriple = { grossG: z.string(), stoneG: z.string(), netG: z.string() };
/** The stored check of one piece. `hallmark` is true when the step was settled, `noHallmark` when the piece has none. byName, at and reweighG are null on checks stored before they were kept. */
export const pieceCheck = z.object({
  byName: z.string().nullable(),
  at: z.string().nullable(),
  reweighG: z.string().nullable(),
  scaleAgrees: z.boolean(),
  hallmark: z.boolean(),
  noHallmark: z.boolean(),
  deductions: z.boolean(),
});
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
      subTypeId: z.string().nullable(),
      subType: z.string().nullable(),
      purityId: z.string().nullable(),
      styleId: z.string().nullable(),
      collection: z.string().nullable(),
      size: z.string().nullable(),
      huid: z.string().nullable(),
      stoneCount: z.number().int().nullable(),
      ...weightTriple,
      /** The stones by type, in slip order, and the wax weight. */
      stones: z.array(pieceStone),
      waxG: z.string().nullable(),
      /** The description written on the tag, shown in the piece drawer. */
      note: z.string().nullable(),
      scaleId: z.string().nullable(),
      trayNo: z.number().int().nullable(),
      taggedByName: z.string().nullable(),
      taggedAt: z.string().nullable(),
      checked: z.boolean(),
      /** The check on the piece: who, when, the re-weigh and the answers; null while not checked. */
      check: pieceCheck.nullable(),
      retag: z.object({ byName: z.string(), at: z.string(), reason: z.string().nullable() }).nullable(),
      photoFileIds: z.array(z.string()),
      version: z.number().int(),
    }),
  ),
  progress: z.object({ tagged: z.number().int(), expected: z.number().int(), checked: z.number().int() }),
  /** Net gold of the pieces tagged so far (S6 AC4). */
  netSoFarG: z.string(),
  /** The weight of the parcel's tags weighed on their own (EP-21-S15); null until entered. */
  tagWeight: z
    .object({ weightG: z.string(), text: z.string(), scaleId: z.string().nullable(), byName: z.string().nullable(), at: z.string().nullable() })
    .nullable(),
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
      /** The tags weighed on their own, entered with the parcel (EP-21-S15). Optional; same figure as recordParcelTagWeight. */
      tagWeight: z.object({ value: z.string().trim().max(32), unit: z.enum(TAG_WEIGHT_UNITS) }).optional(),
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
  /**
   * Remove one tray (its 1-based `trayNo`) from a weighed parcel before any tag is saved (S3 "add
   * or remove trays before tagging"). The last weighing can't be removed; the rest are relabelled.
   */
  removeParcelWeighing: defineOperation({
    name: 'removeParcelWeighing',
    kind: 'command',
    input: z.object({ parcelId: parcelCode, version, trayNo: z.number().int().min(1) }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /**
   * Record the weight of the parcel's tags, cut off and weighed on their own (EP-21-S15). Allowed
   * any time the parcel is open, also after tagging started; it replaces an earlier figure. The
   * tag weight is added to the pieces in the exact-match gate, so a late one can stop the parcel.
   * `value` is the figure as typed, in `unit`; the scale is optional.
   */
  recordParcelTagWeight: defineOperation({
    name: 'recordParcelTagWeight',
    kind: 'command',
    input: z.object({
      parcelId: parcelCode,
      version,
      tagWeight: z.object({ value: z.string().trim().max(32), unit: z.enum(TAG_WEIGHT_UNITS) }),
      scaleId: z.string().trim().max(64).optional(),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /**
   * Tag one piece of the parcel (S5, S6, S7): a `draft` piece with its own weights, counted against
   * the manifest under the parcel lock. `id` is the tag number. A create, so the Idempotency-Key
   * answers a repeat with the same tag.
   */
  saveTag: defineOperation({
    name: 'saveTag',
    kind: 'create',
    input: z.object(tagFields),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /**
   * Save a tag again (a re-tag, S9 AC3, or the owner's re-check on a stopped parcel, S13 AC4),
   * keyed by its tag number at its version. Clears its check and any send-back (FR-21-11).
   */
  updateTag: defineOperation({
    name: 'updateTag',
    kind: 'command',
    input: z.object({ ...tagFields, version }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** The three checks on one piece (S8): all three must be true (the hallmark may be "none on the piece") and the re-weigh must equal the tag. */
  qcTick: defineOperation({
    name: 'qcTick',
    kind: 'command',
    input: z.object({
      parcelId: parcelCode,
      tagNo,
      reweighG: weightG,
      scaleAgrees: z.boolean(),
      /** True when the hallmark step is settled: the hallmark matches, or the piece has none. */
      hallmark: z.boolean(),
      /** True when the checker said the piece has no hallmark; stored apart, the step passes either way. */
      noHallmark: z.boolean().optional(),
      deductions: z.boolean(),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** Send a tag back to be weighed again (S9): clears its check and names who asked and why. */
  sendTagBack: defineOperation({
    name: 'sendTagBack',
    kind: 'command',
    input: z.object({ parcelId: parcelCode, tagNo, version, reason: z.string().trim().max(300).optional() }),
    result: okResult,
    errors: ERROR_CODES,
  }),
} as const;
