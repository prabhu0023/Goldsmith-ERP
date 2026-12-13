/**
 * The exact-match gate operations (EP-23). `parcelId` is the parcel code (BATCH-2026-044). The
 * verdict is the server's: it is worked out from the stored weighings and tags on every tag save
 * and stored on the parcel; no input carries a verdict, a gap or a ceiling. Weights cross as
 * four-decimal gram strings; `gapUnits` also gives the gaps as integer units of 0.0001 g.
 */
import { z } from 'zod';
import { createdResult, okResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const parcelCode = z.string().trim().min(1).max(64);
const version = z.number().int().min(1);
const weightTriple = z.object({ grossG: z.string(), stoneG: z.string(), netG: z.string() });
/** One earlier released parcel of the karigar on the "Is this like him?" panel (S13). */
const recentGap = z.object({
  parcelId: z.string(),
  /** The signed pure gold gap, units of 0.0001 g (short is negative). */
  gapUnits: z.number().int(),
  gapG: z.string(),
  /** |gap| as "28 mg". */
  gapMg: z.string(),
  /** UTC ISO time. */
  releasedAt: z.string(),
});
/** The verdict of one parcel as the match screen reads it (EP-23-S1, S2, S3). */
export const parcelVerdict = z.object({
  verdict: z.enum(['incomplete', 'exact', 'last_digit', 'mismatch']),
  /** What the parcel weighed: the sum of its weighings. */
  said: weightTriple,
  /** What the tags add up to: the pieces plus the tag weight (EP-23-S15). */
  tags: weightTriple,
  /** The tagged pieces alone. */
  pieces: weightTriple,
  /** The parcel's tag weight; `entered` false counts as 0. */
  tagWeight: z.object({ weightG: z.string(), text: z.string(), entered: z.boolean() }),
  /** Tags minus weighings (short is negative); null while incomplete. */
  gap: weightTriple.nullable(),
  gapUnits: z.object({ gross: z.number().int(), stone: z.number().int(), net: z.number().int() }).nullable(),
  /** The largest gap of the three, as grams and as "0.4 mg"; null while incomplete. */
  worstG: z.string().nullable(),
  worstMg: z.string().nullable(),
  /** The ceiling as a count of 0.00005 g half-steps (G10), shown "0.00065". */
  ceiling: z.object({ halfSteps: z.number().int(), ceilingG: z.string(), line: z.string(), weighings: z.number().int() }),
  expected: z.number().int(),
  tagged: z.number().int(),
  checked: z.number().int(),
  status: z.enum(['open', 'stopped', 'released']),
  resolution: z.enum(['sent_back', 'rechecking', 'loss_accepted']).nullable(),
  recheckTagNo: z.string().nullable(),
  /** An open raised problem on the parcel (EP-24) holds the three ways out. */
  openProblem: z.boolean(),
  /** UTC ISO times. */
  stoppedAt: z.string().nullable(),
  releasedAt: z.string().nullable(),
  releasedByName: z.string().nullable(),
  jobId: z.string().nullable(),
  karigar: z.object({ id: z.string(), name: z.string() }),
  version: z.number().int(),
});
export const matchGateOperations = {
  /** The stored verdict of one parcel; a parcel never evaluated gets it worked out, not stored. */
  readParcelVerdict: defineOperation({
    name: 'readParcelVerdict',
    kind: 'read',
    input: z.object({ parcelId: parcelCode }),
    result: z.object({ ok: z.literal(true), verdict: parcelVerdict }),
    errors: ERROR_CODES,
  }),
  /**
   * Release an exact or last-digit parcel into stock (S4, S5), at its version, once every piece is
   * checked; settles the parcel's job (S8). `id` is the parcel code. A create, so the
   * Idempotency-Key answers a repeat with the first result (S4 AC5).
   */
  releaseParcel: defineOperation({
    name: 'releaseParcel',
    kind: 'create',
    input: z.object({ parcelId: parcelCode, version }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /** The owner sends a stopped parcel back to the karigar: the job is on the bench again (S9). */
  ownerSendBack: defineOperation({
    name: 'ownerSendBack',
    kind: 'command',
    input: z.object({ parcelId: parcelCode, version }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** The owner points to one tag of a stopped parcel to be saved again (S10). */
  ownerRecheckTag: defineOperation({
    name: 'ownerRecheckTag',
    kind: 'command',
    input: z.object({ parcelId: parcelCode, version, tagNo: z.string().trim().min(1).max(64) }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /**
   * The owner releases a stopped mismatch with the loss booked and a reason (S11); the reason is
   * trimmed by the server and needs 3 characters.
   */
  ownerAcceptLoss: defineOperation({
    name: 'ownerAcceptLoss',
    kind: 'command',
    input: z.object({ parcelId: parcelCode, version, reason: z.string().max(300) }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /**
   * "Is this like him?" (S13, G4): the parcel's karigar, the gold issued on its job, his last six
   * released-parcel gaps other than this parcel (newest first) and today's gap against his usual
   * ("No earlier parcels to compare with." when he has none). Today's gap and `usual` are null
   * while the parcel has no gap (incomplete).
   */
  readKarigarRecentGaps: defineOperation({
    name: 'readKarigarRecentGaps',
    kind: 'read',
    input: z.object({ parcelId: parcelCode }),
    result: z.object({
      ok: z.literal(true),
      karigar: z.object({ id: z.string(), name: z.string(), specialty: z.string().nullable() }),
      goldIssuedG: z.string().nullable(),
      todayUnits: z.number().int().nullable(),
      todayMg: z.string().nullable(),
      gaps: z.array(recentGap).max(6),
      usual: z.object({ line: z.string(), notHisNormal: z.boolean() }).nullable(),
    }),
    errors: ERROR_CODES,
  }),
};
