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
  designId: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  settledAt: z.string().nullable(),
  version: z.number().int(),
});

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
} as const;
