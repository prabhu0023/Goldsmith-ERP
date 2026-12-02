/**
 * The karigar portal operations (EP-20). `jobId` is the job code (MO-2026-119); a karigar reaches
 * only their own jobs, another karigar's job answers not_found (EP-20-S1). No price, margin,
 * invoice, customer, lead or stock field is in any result.
 */
import { z } from 'zod';
import { createdResult, okResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
import { myJob } from './users-contract.js';
const jobCode = z.string().trim().min(1).max(64);
const version = z.number().int().min(1);
export const karigarPortalOperations = {
  /**
   * Send a ready job to the showroom (EP-20-S6): the job becomes handed_over and a parcel
   * (BATCH-YYYY-NNN) is made for it at stage 1. `id` is the parcel code. Staff and the owner may
   * hand over for the karigar (decision 3b, user answer 3).
   */
  handOver: defineOperation({
    name: 'handOver',
    kind: 'create',
    input: z.object({ jobId: jobCode, version }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /**
   * The karigar's bench (EP-20-S3): open jobs (not handed over, not cancelled) by agreed date then
   * code, and the jobs handed over in the current Asia/Kolkata calendar year.
   */
  readMyBench: defineOperation({
    name: 'readMyBench',
    kind: 'read',
    input: z.object({}),
    result: z.object({ ok: z.literal(true), jobs: z.array(myJob), finishedThisYear: z.number().int() }),
    errors: ERROR_CODES,
  }),
  /**
   * Write the bench note the desk reads (EP-20-S10a) on the karigar's own job that is not handed
   * over or cancelled. Trimmed, at most 500 characters (FU-EP20-01); an empty note clears it.
   */
  updateJobNote: defineOperation({
    name: 'updateJobNote',
    kind: 'command',
    input: z.object({ jobId: jobCode, version, benchNote: z.string().trim().max(500) }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /**
   * Raise a problem on a job (EP-20-S8): the problem (PR-NNN) is stored open and the job stops
   * until the owner starts it again. `id` is the problem code. A karigar raises only on their own
   * job that is not handed over; EP-24 widens `targetKind` to parcels and pieces.
   */
  raiseProblem: defineOperation({
    name: 'raiseProblem',
    kind: 'create',
    input: z.object({ targetKind: z.literal('job'), targetId: jobCode, text: z.string().max(1000) }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
} as const;
