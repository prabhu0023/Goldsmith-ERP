/**
 * Edit proposals (EP-25-S2, S4, S10, S13). Staff propose a change to one field of an in-stock
 * piece with a reason; the owner reads the open proposals and refuses, or agrees and applies with
 * a token (EP-25-S5, S7). Values go out as display strings: grams to four decimals, a stone count as
 * its number, a purity by its label, other text as it is. `deltaG` and the net gold lines are
 * computed on the server from integer units, for weight fields only. No token digits are ever
 * returned; `token` says only when the latest one was issued, when it expires and whether it went.
 */
import { z } from 'zod';
import { EDIT_STATUSES, EDITABLE_FIELDS } from '../domain/edits.js';
import { PIECE_STATES } from '../domain/piece-lifecycle.js';
import { createdResult, okResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const person = z.object({ name: z.string() });
/** One proposal as the owner panel, the proposer and the edit history show it. */
export const editProposal = z.object({
  /** The edit's code (ED-102). */
  editId: z.string(),
  version: z.number().int(),
  status: z.enum(EDIT_STATUSES),
  tagNo: z.string(),
  pieceName: z.string(),
  pieceStatus: z.enum(PIECE_STATES),
  field: z.enum(EDITABLE_FIELDS),
  from: z.string(),
  to: z.string(),
  /** After minus before in grams ("-0.0400"); null unless a weight field. */
  deltaG: z.string().nullable(),
  /** Net gold with the old and the new value; null unless a weight field. */
  netBeforeG: z.string().nullable(),
  netAfterG: z.string().nullable(),
  proposedBy: person,
  reason: z.string().nullable(),
  proposedAt: z.iso.datetime().nullable(),
  decidedBy: person.nullable(),
  decidedAt: z.iso.datetime().nullable(),
  voidReason: z.enum(['sold', 'scrapped']).nullable(),
  refuseReason: z.string().nullable(),
  /** The latest token of a `token_sent` proposal, never its digits; else null. */
  token: z.object({ issuedAt: z.iso.datetime(), expiresAt: z.iso.datetime(), sent: z.boolean() }).nullable(),
});
export type EditProposalItem = z.infer<typeof editProposal>;
export const editOperations = {
  /** Staff or owner propose a new value for one field of an in-stock piece (EP-25-S2, S3). */
  proposeEdit: defineOperation({
    name: 'proposeEdit',
    kind: 'create',
    input: z.object({
      tagNo: z.string().trim().min(1),
      field: z.enum(EDITABLE_FIELDS),
      to: z.string().trim().max(200),
      reason: z.string().max(1000),
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /** The open proposals (`proposed`, `token_sent`), oldest first; owner only (EP-25-S4). */
  listEditProposals: defineOperation({
    name: 'listEditProposals',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(editProposal),
    errors: ERROR_CODES,
  }),
  /** One proposal, for the owner or its proposer (EP-25-S4 AC4). */
  readEditProposal: defineOperation({
    name: 'readEditProposal',
    kind: 'read',
    input: z.object({ editId: z.string().trim().min(1) }),
    result: z.object({ ok: z.literal(true), edit: editProposal }),
    errors: ERROR_CODES,
  }),
  /** A piece's applied, refused and void proposals, newest decision first, and its open one (EP-25-S13). */
  listPieceEditHistory: defineOperation({
    name: 'listPieceEditHistory',
    kind: 'list',
    input: z.object({ tagNo: z.string().trim().min(1), ...pageInput }),
    result: pageResult(editProposal).extend({
      open: z
        .object({
          editId: z.string(),
          field: z.enum(EDITABLE_FIELDS),
          proposedBy: person,
          status: z.enum(['proposed', 'token_sent']),
        })
        .nullable(),
    }),
    errors: ERROR_CODES,
  }),
  /**
   * The owner agrees to an open proposal: a new 6-digit token goes to his own WhatsApp and the
   * proposal is `token_sent` (EP-25-S5, S6). `sent` false: the code could not be delivered and
   * `message` says so; the token issued for it can never apply.
   */
  ownerAgreeEdit: defineOperation({
    name: 'ownerAgreeEdit',
    kind: 'command',
    input: z.object({
      editId: z.string().trim().min(1),
      version: z.number().int().min(1).optional(),
    }),
    result: z.object({
      ok: z.literal(true),
      sent: z.boolean(),
      message: z.string().nullable(),
      expiresAt: z.iso.datetime(),
    }),
    errors: ERROR_CODES,
  }),
  /**
   * The owner applies an open proposal with the token from his WhatsApp ("480 913" or "480913");
   * the token is needed unless the shop rule `requireEditToken` is off (EP-25-S7, S8, G18).
   */
  applyEdit: defineOperation({
    name: 'applyEdit',
    kind: 'command',
    input: z.object({
      editId: z.string().trim().min(1),
      version: z.number().int().min(1).optional(),
      token: z
        .string()
        .trim()
        .regex(/^\d{3}\s?\d{3}$/, 'Type the 6 digits of the token.')
        .transform((t) => t.replace(/\s/g, ''))
        .optional(),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** The owner closes an open proposal without a token; the piece keeps its value (EP-25-S10). */
  refuseEdit: defineOperation({
    name: 'refuseEdit',
    kind: 'command',
    input: z.object({
      editId: z.string().trim().min(1),
      version: z.number().int().min(1).optional(),
      reason: z.string().max(500).optional(),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
} as const;
