/**
 * The order copy and karigar job operations (EP-19). `jobId` is the job code (MO-2026-119),
 * `karigarId` the karigar code (KG-01), list entries and designs go by their codes. Weights cross
 * as four-decimal gram strings and reach the handler as integer units of 0.0001 g. Dates are
 * Asia/Kolkata calendar dates (YYYY-MM-DD). No lead, customer or money field is in any result.
 */
import { z } from 'zod';
import { JOB_MESSAGES, JOB_STATUSES } from '../domain/karigar-jobs.js';
import {
  categoryCode,
  createdResult,
  designCode,
  nonNegativeWeightG,
  okResult,
  purityCode,
  styleCode,
  weightG,
} from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

const jobCode = z.string().trim().min(1).max(64);
const karigarCode = z.string().trim().min(1).max(64);
const version = z.number().int().min(1);
const benchNote = z.string().trim().max(500).optional();
const entryRef = z.object({ id: z.string(), name: z.string() });

/** One job as the desk (owner and staff) reads it. */
export const deskJob = z.object({
  id: z.string(),
  orderCopyId: z.string().nullable(),
  title: z.string().nullable(),
  style: z.string().nullable(),
  qty: z.number().int().nullable(),
  purity: z.string().nullable(),
  karigar: entryRef,
  status: z.enum(JOB_STATUSES),
  stopped: z.boolean(),
  /** UTC ISO time. */
  sentAt: z.string().nullable(),
  /** Shop dates (YYYY-MM-DD). */
  dueDate: z.string().nullable(),
  confirmedDate: z.string().nullable(),
  agreedDate: z.string().nullable(),
  overdueDays: z.number().int(),
  targetGrossG: z.string(),
  targetNetG: z.string(),
  toleranceG: z.string(),
  goldIssuedG: z.string(),
  /** The allowance copied from the karigar at send (decision 1a); null for a job without an order copy. */
  allowanceBp: z.number().int().nullable(),
  brief: z.string().nullable(),
  referenceImageFileIds: z.array(z.string()),
  /** The karigar's latest note to the desk, else null. */
  benchNote: z.string().nullable(),
  designId: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  settledAt: z.string().nullable(),
  version: z.number().int(),
});

/** One card on the job tracker (EP-19-S8). */
export const trackerCard = z.object({
  id: z.string(),
  title: z.string().nullable(),
  karigar: entryRef,
  qty: z.number().int().nullable(),
  status: z.enum(JOB_STATUSES),
  /** Shop date (YYYY-MM-DD): the confirmed date, else the due date. */
  agreedDate: z.string().nullable(),
  overdueDays: z.number().int(),
  stopped: z.boolean(),
  version: z.number().int(),
  /** The lead this job was made from (its code), or null for a job sent without one. Desk only: no customer field. */
  leadId: z.string().nullable(),
});

const lane = z.array(trackerCard);

export const jobOperations = {
  /** Send an order copy to a karigar: the job, its order copy and the gold issue in one transaction (S2). */
  createOrderCopyAndJob: defineOperation({
    name: 'createOrderCopyAndJob',
    kind: 'create',
    input: z.object({
      title: z.string().trim().max(120),
      brief: z.string().trim().max(1000),
      qty: z.number().int(),
      purityId: purityCode,
      styleId: styleCode.optional(),
      categoryId: categoryCode.optional(),
      designId: designCode.optional(),
      targetGrossG: weightG,
      targetNetG: weightG,
      toleranceG: weightG,
      /** May be empty: the server answers "Pick who makes it." on this field. */
      karigarId: z.string().trim().max(64),
      dueDate: z.iso.date(),
      goldIssuedG: nonNegativeWeightG(JOB_MESSAGES.goldNegative),
      referenceImageFileIds: z.array(z.string().trim().min(1)).max(10).optional(),
      /** With `lineNo`, the send is the make route of that lead line (EP-30-S5): the lead code. Both or neither. */
      leadId: z.string().trim().min(1).optional(),
      /** Zero-based position of the lead line this send makes. */
      lineNo: z.number().int().min(0).optional(),
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  readJob: defineOperation({
    name: 'readJob',
    kind: 'read',
    input: z.object({ jobId: jobCode }),
    result: z.object({ ok: z.literal(true), job: deskJob }),
    errors: ERROR_CODES,
  }),
  /** The gold hint under "Pure gold issued to …" (S4); it is never copied into the issued figure. */
  readSuggestedGold: defineOperation({
    name: 'readSuggestedGold',
    kind: 'read',
    input: z.object({ karigarId: karigarCode, qty: z.number().int().min(1), targetGrossG: weightG }),
    result: z.object({ ok: z.literal(true), suggestedG: z.string(), targetG: z.string(), allowanceBp: z.number().int() }),
    errors: ERROR_CODES,
  }),
  acceptJob: defineOperation({
    name: 'acceptJob',
    kind: 'command',
    input: z.object({ jobId: jobCode, version, confirmedDate: z.iso.date() }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  startJob: defineOperation({
    name: 'startJob',
    kind: 'command',
    input: z.object({ jobId: jobCode, version, benchNote }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  markJobReady: defineOperation({
    name: 'markJobReady',
    kind: 'command',
    input: z.object({ jobId: jobCode, version, benchNote }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /**
   * The tracker (EP-19-S8): open jobs (not handed over, not cancelled) in their status lanes; a
   * late job also shows in `overdue`, worst first. `karigarId` narrows every lane to one karigar.
   */
  readJobTracker: defineOperation({
    name: 'readJobTracker',
    kind: 'read',
    input: z.object({ karigarId: karigarCode.optional() }),
    result: z.object({
      ok: z.literal(true),
      lanes: z.object({ sent: lane, accepted: lane, on_bench: lane, ready: lane }),
      overdue: lane,
      total: z.number().int(),
    }),
    errors: ERROR_CODES,
  }),
  /** Jobs past their agreed date, worst first (EP-19-S10); `reminded` means a reminder went out today. */
  readOverdueJobs: defineOperation({
    name: 'readOverdueJobs',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      count: z.number().int(),
      jobs: z.array(z.object({ id: z.string(), karigar: entryRef, overdueDays: z.number().int(), reminded: z.boolean() })),
    }),
    errors: ERROR_CODES,
  }),
  /**
   * Cancel a job still in `sent` (EP-19-S11, decision 2a): its issued gold, less earlier returns,
   * goes back to the pool in one `returned` entry.
   */
  cancelJob: defineOperation({
    name: 'cancelJob',
    kind: 'command',
    input: z.object({ jobId: jobCode, version, reason: z.string().trim().min(3).max(500) }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** The settlement of one job (EP-19-S12), owner only. `lossG` may be zero or negative. */
  readJobSettlement: defineOperation({
    name: 'readJobSettlement',
    kind: 'read',
    input: z.object({ jobId: jobCode }),
    result: z.object({
      ok: z.literal(true),
      settlement: z.object({
        jobId: z.string(),
        issuedG: z.string(),
        /** Gold returned to the pool for the job before it was settled. */
        returnedG: z.string(),
        netReturnedG: z.string(),
        lossG: z.string(),
        allowedLossG: z.string(),
        allowanceBp: z.number().int(),
        flagged: z.boolean(),
        /** UTC ISO time. */
        settledAt: z.string(),
      }),
    }),
    errors: ERROR_CODES,
  }),
  /**
   * A draft order copy from a sold-out design (EP-19-S13, G3): the design, its category and style,
   * and the maker of its latest piece if still active. It stores nothing and carries no weight.
   */
  readReorderDraft: defineOperation({
    name: 'readReorderDraft',
    kind: 'read',
    input: z.object({ designId: designCode }),
    result: z.object({
      ok: z.literal(true),
      draft: z.object({
        designId: z.string(),
        title: z.string(),
        category: entryRef,
        style: entryRef,
        karigar: entryRef.nullable(),
        /** "<name> is no longer active. Pick another karigar." when the maker was deactivated. */
        karigarNote: z.string().nullable(),
      }),
    }),
    errors: ERROR_CODES,
  }),
} as const;
