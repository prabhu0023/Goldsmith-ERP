/**
 * Touch estimates. `createEstimate` makes one estimate (EST-YYYY-NNN) for an existing customer from
 * in-stock pieces; every figure is stored as it was at that moment. `approveEstimate` is the
 * second person's approval (EA-YYYY-NNN); the maker cannot approve. `listEstimates` pages them
 * newest first and `readEstimate` is one sheet. The sale of an approved estimate is `stockOut`
 * with `estimateId` (stock-out-contract.ts). Weights are four-decimal gram texts, touch is the text
 * of points ("99", "82.4") and money is a two-decimal text ("5397.00"); no field name ends in INR.
 * Empty tag lists and a blank customer pass validation on purpose: the handler answers them with
 * the ESTIMATE_MESSAGES sentences as `rule_refused`, as `createApproval` does.
 */
import { z } from 'zod';
import { ADD_ON_SOURCES, ESTIMATE_STATUSES } from '../domain/estimate-rules.js';
import { createdResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

const customerRef = z.object({ id: z.string(), name: z.string(), phone: z.string().nullable() });
const estimateStatus = z.enum(ESTIMATE_STATUSES);
const estimateCode = z.string().trim().min(1).max(64);

const estimateItem = z.object({
  id: z.string(),
  status: estimateStatus,
  customer: customerRef,
  createdAt: z.iso.datetime(),
  createdByName: z.string(),
  pieceCount: z.number().int(),
  /** The sum of the line fine gold figures, grams to four decimals. */
  fineGold: z.string(),
  /** The stock-out code once sold, else null. */
  stockOutId: z.string().nullable(),
});

const estimateStone = z.object({
  type: z.string(),
  weightG: z.string(),
  /** Rupees per gram, two decimals. */
  rate: z.string(),
  /** Rupees, two decimals. */
  amount: z.string(),
});

const estimateLine = z.object({
  /** The line number on the estimate, counting from 1. */
  position: z.number().int(),
  tagNo: z.string(),
  name: z.string(),
  categoryName: z.string().nullable(),
  huid: z.string().nullable(),
  purity: z.string(),
  grossG: z.string(),
  stoneG: z.string(),
  netG: z.string(),
  /** Touch points of the piece's purity, "91.6". */
  touch: z.string(),
  /** The customer's add-on points, "7.4"; "0" when none is set. */
  addOn: z.string(),
  /** 'none' when the customer has no figure for the piece's category or the piece has no category. */
  addOnSource: z.enum(ADD_ON_SOURCES),
  chargedTouch: z.string(),
  fineGold: z.string(),
  stones: z.array(estimateStone),
  stoneAmount: z.string(),
  hallmarkCharge: z.string(),
});

const estimateTotalsRecord = z.object({
  count: z.number().int(),
  grossG: z.string(),
  stoneG: z.string(),
  netG: z.string(),
  fineGold: z.string(),
  stoneAmount: z.string(),
  hallmarkPieces: z.number().int(),
  hallmarkCharge: z.string(),
});

const estimateRecord = z.object({
  id: z.string(),
  status: estimateStatus,
  customer: customerRef,
  note: z.string().nullable(),
  createdByName: z.string(),
  createdAt: z.iso.datetime(),
  /** The approval record, null until someone else approves. */
  approval: z.object({ code: z.string(), by: z.string(), at: z.iso.datetime() }).nullable(),
  /** The sale, null until sold. */
  stockOut: z.object({ id: z.string(), invoiceNo: z.string() }).nullable(),
  lines: z.array(estimateLine),
  totals: estimateTotalsRecord,
});

export const estimateOperations = {
  createEstimate: defineOperation({
    name: 'createEstimate',
    kind: 'create',
    input: z
      .object({
        /** An existing customer's code; a blank one is answered by the handler. */
        customerId: z.string().trim().max(64),
        tagNos: z.array(z.string().trim().min(1)),
        note: z.string().trim().max(500).optional(),
      })
      .strict(),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  approveEstimate: defineOperation({
    name: 'approveEstimate',
    kind: 'command',
    input: z.object({ estimateId: estimateCode }).strict(),
    result: z.object({ ok: z.literal(true), approvalId: z.string() }),
    errors: ERROR_CODES,
  }),
  listEstimates: defineOperation({
    name: 'listEstimates',
    kind: 'list',
    input: z
      .object({
        ...pageInput,
        status: estimateStatus.optional(),
        customerId: z.string().trim().min(1).max(64).optional(),
      })
      .strict(),
    result: pageResult(estimateItem),
    errors: ERROR_CODES,
  }),
  readEstimate: defineOperation({
    name: 'readEstimate',
    kind: 'read',
    input: z.object({ estimateId: estimateCode }).strict(),
    result: z.object({ ok: z.literal(true), estimate: estimateRecord }),
    errors: ERROR_CODES,
  }),
} as const;
