/**
 * Stock-out (EP-26). `stockOut` records one sale of one or more in-stock pieces: it takes the
 * tag numbers, one seller (the signed-in person when left out), the billing-book reference and
 * the tax invoice number. The input is strict, so a price or amount field is refused as
 * validation (pricing is off in v1). Empty lists and blank text pass validation on purpose: the
 * handler answers them with the prototype sentences as `rule_refused`. `listSellers` is the
 * seller picker: active staff and the owner.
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
} as const;
