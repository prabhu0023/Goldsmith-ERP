/**
 * Stock-out (EP-26). `stockOut` records one sale of one or more in-stock pieces: it takes the
 * tag numbers, one seller (the signed-in person when left out), the billing-book reference and
 * the tax invoice number. The input is strict, so a price or amount field is refused as
 * validation (pricing is off in v1). Empty lists and blank text pass validation on purpose: the
 * handler answers them with the prototype sentences as `rule_refused`. `listSellers` is the
 * seller picker: active staff and the owner. The reads (EP-26-S4, S11, S13): `listStockOuts` pages
 * the sales newest first, `readStockOut` is one record with its pieces, and `readStockOutToday`
 * counts today's pieces out and their pure gold (Asia/Kolkata day). Weights are four-decimal gram
 * strings; no read has an amount or value (pricing is off in v1). With `approvalId` the pieces are
 * lines of an on-approval memo (see approvals-contract.ts) and are marked sold on it. With `estimateId`
 * the pieces are exactly the lines of an approved estimate (see estimates-contract.ts).
 */
import { z } from 'zod';
import { createdResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const sellerItem = z.object({
  userId: z.string(),
  name: z.string(),
  role: z.enum(['staff', 'owner']),
});
const person = z.object({ userId: z.string(), name: z.string() });
const stockOutItem = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  sellerName: z.string(),
  actorName: z.string(),
  reference: z.string(),
  invoiceNo: z.string(),
  pieceCount: z.number().int(),
  pureGoldG: z.string(),
  /** The lead code and customer code of a sale made for a lead or a customer, else null. */
  leadId: z.string().nullable(),
  customerId: z.string().nullable(),
});
const stockOutRecord = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  seller: person,
  actor: person,
  reference: z.string(),
  invoiceNo: z.string(),
  pieceCount: z.number().int(),
  pureGoldG: z.string(),
  leadId: z.string().nullable(),
  customerId: z.string().nullable(),
  /** The estimate code when the sale was made from an estimate, else null. */
  estimateId: z.string().nullable(),
  pieces: z.array(
    z.object({
      tagNo: z.string(),
      name: z.string(),
      purity: z.string().nullable(),
      huid: z.string().nullable(),
      pureGoldG: z.string(),
    }),
  ),
});
export const stockOutOperations = {
  stockOut: defineOperation({
    name: 'stockOut',
    kind: 'create',
    input: z
      .object({
        tagNos: z.array(z.string().trim().min(1)),
        sellerId: z.string().trim().min(1).max(64).optional(),
        reference: z.string().max(200),
        invoiceNo: z.string().max(200),
        /** A sale for a lead: every tag must be linked to it (EP-30). */
        leadId: z.string().trim().min(1).max(64).optional(),
        /** The buyer; the lead's customer when left out. */
        customerId: z.string().trim().min(1).max(64).optional(),
        /** A sale of pieces out on approval: the memo code. Every tag must be an open line of it; the customer is the memo's. */
        approvalId: z.string().trim().min(1).max(64).optional(),
        /** The finance sale of an approved estimate: the estimate code. The tags must be exactly its pieces; the customer is the estimate's. */
        estimateId: z.string().trim().min(1).max(64).optional(),
      })
      .strict(),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  listSellers: defineOperation({
    name: 'listSellers',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(sellerItem),
    errors: ERROR_CODES,
  }),
  listStockOuts: defineOperation({
    name: 'listStockOuts',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(stockOutItem),
    errors: ERROR_CODES,
  }),
  readStockOut: defineOperation({
    name: 'readStockOut',
    kind: 'read',
    input: z.object({ stockOutId: z.string().trim().min(1) }),
    result: z.object({ ok: z.literal(true), stockOut: stockOutRecord }),
    errors: ERROR_CODES,
  }),
  readStockOutToday: defineOperation({
    name: 'readStockOutToday',
    kind: 'read',
    input: z.object({}),
    result: z.object({ ok: z.literal(true), piecesOut: z.number().int(), pureGoldG: z.string() }),
    errors: ERROR_CODES,
  }),
} as const;
