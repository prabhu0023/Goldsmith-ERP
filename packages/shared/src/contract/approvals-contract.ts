/**
 * On approval: jewellery sent to a customer to look at, then sold or returned. `createApproval`
 * makes one memo (APR-YYYY-NNN) for an existing customer, an optional lead and a due date, and
 * moves every piece to on_approval. The input is strict, so a price or amount field is refused as
 * validation (pricing is off in v1). An empty tag list and a blank or unreadable customer or due
 * date pass validation on purpose: the handler answers them with the APPROVAL_MESSAGES sentences
 * as `rule_refused`, as `stockOut` does. `listApprovals` pages memos (open ones by due date),
 * `readApproval` is one memo with its lines, the shop's details for the printout and the totals.
 * `returnApprovalPiece` weighs a piece that came back: a matching weight puts it back in stock, a
 * different one holds the line for the owner, who answers with `ownerDecideApprovalReturn`. A
 * sale of memo pieces goes through `stockOut` with `approvalId`. Weights are four-decimal gram
 * strings; no field has an amount or value.
 */
import { z } from 'zod';
import { APPROVAL_LINE_STATUSES } from '../domain/approval-rules.js';
import { createdResult, pageInput, pageResult, weightG } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const customerRef = z.object({ id: z.string(), name: z.string(), phone: z.string().nullable() });
const memoState = z.enum(['out', 'overdue', 'partly_settled', 'closed']);
const approvalItem = z.object({
  id: z.string(),
  customer: customerRef,
  leadId: z.string().nullable(),
  createdAt: z.iso.datetime(),
  /** Shop date YYYY-MM-DD. */
  dueDate: z.string(),
  status: z.enum(['open', 'closed']),
  state: memoState,
  label: z.string(),
  /** Whole days to the due date; negative when over. */
  daysLeft: z.number().int(),
  pieceCount: z.number().int(),
  /** Lines that are returned or sold. */
  settledCount: z.number().int(),
  /** Lines waiting for the owner after a weight difference. */
  heldCount: z.number().int(),
  netG: z.string(),
  createdByName: z.string(),
});
const approvalLine = z.object({
  /** The line number on the memo, counting from 1. */
  position: z.number().int(),
  tagNo: z.string(),
  name: z.string(),
  purity: z.string().nullable(),
  huid: z.string().nullable(),
  grossG: z.string(),
  stoneG: z.string(),
  netG: z.string(),
  status: z.enum(APPROVAL_LINE_STATUSES),
  /** The signed gap of the held weighing; kept for history after the decision. */
  heldGapG: z.string().nullable(),
  heldAt: z.iso.datetime().nullable(),
  returnedAt: z.iso.datetime().nullable(),
  scaleName: z.string().nullable(),
  decision: z.enum(['accepted', 'rejected']).nullable(),
  decisionNote: z.string().nullable(),
  /** The stock-out code a sold line belongs to. */
  soldOn: z.string().nullable(),
});
const approvalRecord = z.object({
  id: z.string(),
  shop: z.object({ name: z.string(), address: z.string().nullable(), gstin: z.string().nullable() }),
  customer: customerRef,
  leadId: z.string().nullable(),
  dueDate: z.string(),
  note: z.string().nullable(),
  createdByName: z.string(),
  createdAt: z.iso.datetime(),
  status: z.enum(['open', 'closed']),
  state: memoState,
  label: z.string(),
  daysLeft: z.number().int(),
  lines: z.array(approvalLine),
  totals: z.object({ count: z.number().int(), grossG: z.string(), stoneG: z.string(), netG: z.string() }),
});
const memoCode = z.string().trim().min(1).max(64);
export const approvalOperations = {
  createApproval: defineOperation({
    name: 'createApproval',
    kind: 'create',
    input: z
      .object({
        /** An existing customer's code; a blank one is answered by the handler. */
        customerId: z.string().trim().max(64),
        leadId: z.string().trim().min(1).max(64).optional(),
        /** Shop date YYYY-MM-DD; any date, the handler refuses one it cannot read. */
        dueDate: z.string().trim().max(32),
        note: z.string().trim().max(500).optional(),
        tagNos: z.array(z.string().trim().min(1)),
      })
      .strict(),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  listApprovals: defineOperation({
    name: 'listApprovals',
    kind: 'list',
    input: z
      .object({
        ...pageInput,
        status: z.enum(['open', 'closed', 'all']).default('open'),
        leadId: z.string().trim().min(1).max(64).optional(),
        customerId: z.string().trim().min(1).max(64).optional(),
      })
      .strict(),
    result: pageResult(approvalItem),
    errors: ERROR_CODES,
  }),
  readApproval: defineOperation({
    name: 'readApproval',
    kind: 'read',
    input: z.object({ approvalId: memoCode }).strict(),
    result: z.object({ ok: z.literal(true), approval: approvalRecord }),
    errors: ERROR_CODES,
  }),
  returnApprovalPiece: defineOperation({
    name: 'returnApprovalPiece',
    kind: 'command',
    input: z.object({ approvalId: memoCode, tagNo: z.string().trim().min(1), grossG: weightG, scaleId: z.string().trim().min(1).max(64) }).strict(),
    result: z.object({
      ok: z.literal(true),
      outcome: z.enum(['returned', 'held']),
      /** Weighed minus tag, signed. */
      gapG: z.string(),
      /** The memo closed with this return. */
      closed: z.boolean(),
    }),
    errors: ERROR_CODES,
  }),
  ownerDecideApprovalReturn: defineOperation({
    name: 'ownerDecideApprovalReturn',
    kind: 'command',
    input: z.object({ approvalId: memoCode, tagNo: z.string().trim().min(1), decision: z.enum(['accept', 'reject']), note: z.string() }).strict(),
    result: z.object({ ok: z.literal(true), closed: z.boolean() }),
    errors: ERROR_CODES,
  }),
} as const;
