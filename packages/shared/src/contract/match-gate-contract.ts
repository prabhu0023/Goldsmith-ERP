/**
 * The exact-match gate operations (EP-23). `parcelId` is the parcel code (BATCH-2026-044). The
 * verdict is the server's: it is worked out from the stored weighings and tags on every tag save
 * and stored on the parcel; no input carries a verdict, a gap or a ceiling. Weights cross as
 * four-decimal gram strings; `gapUnits` also gives the gaps as integer units of 0.0001 g.
 */
import { z } from 'zod';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const parcelCode = z.string().trim().min(1).max(64);
const weightTriple = z.object({ grossG: z.string(), stoneG: z.string(), netG: z.string() });
/** The verdict of one parcel as the match screen reads it (EP-23-S1, S2, S3). */
export const parcelVerdict = z.object({
  verdict: z.enum(['incomplete', 'exact', 'last_digit', 'mismatch']),
  /** What the parcel weighed: the sum of its weighings. */
  said: weightTriple,
  /** What the tags add up to. */
  tags: weightTriple,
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
};
