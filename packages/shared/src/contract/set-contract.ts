/**
 * Piece sets. A set groups pieces under a name and a type from the owner's set-type list
 * (`listReference` with `setTypes`); it has its own code, SET-001. A piece belongs to at most one
 * set. `createSet`, `listSets` and `readSet` make and read sets; `addPieceToSet`,
 * `removePieceFromSet` and `swapSetPiece` change the pieces of an open set (an added piece must be in
 * stock; one that leaves stock later stays in the set, shown by its status, until it is removed
 * or swapped). `sellSet` sells every piece of the set as one stock-out, through the `stockOut`
 * rules; it is refused while any piece is not in stock, and the sentence names those tags. A sold
 * set stays on record and is read only. Weights, prices and amounts are not part of any set read.
 *
 * Blank text and an unknown tag pass validation on purpose: the handler answers them with
 * sentences. Reads and writes are for staff and the owner.
 */
import { z } from 'zod';
import { categoryCode, createdResult, okResult, pageInput, pageResult, setTypeCode, weightG } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

const setCode = z.string().trim().min(1).max(64);
const tagNo = z.string().trim().min(1).max(64);
export const SET_STATUSES = ['open', 'sold'] as const;
const setStatus = z.enum(SET_STATUSES);
const pieceStatus = z.enum(['draft', 'with_owner', 'stopped', 'in_stock', 'on_approval', 'billed', 'scrapped']);

/** One set on the Sets list. */
export const setItem = z.object({
  id: z.string(),
  name: z.string(),
  setType: z.object({ id: z.string(), name: z.string() }),
  status: setStatus,
  pieceCount: z.number().int(),
  /** The sum of the pieces' weights on the scale, and of their pure gold (gross minus stones), as four-decimal grams from integer units. */
  grossG: z.string(),
  pureGoldG: z.string(),
  /** How many pieces are not in stock now (always 0 for a sold set). */
  unavailableCount: z.number().int(),
  /** The stock-out that sold the set ("SO-014"); null while it is open. */
  stockOutId: z.string().nullable(),
  /** The set's own first picture, else the first photo of the first piece that has one (a file code, for the signed link); null when there is none. */
  coverFileId: z.string().nullable(),
  createdAt: z.iso.datetime(),
  version: z.number().int(),
});

/** One piece of a set, with its status now. */
export const setMember = z.object({
  tagNo: z.string(),
  name: z.string(),
  /** The product: the piece's category ("Nakas"), else its kind; null when neither is recorded. */
  product: z.string().nullable(),
  purity: z.string().nullable(),
  grossG: z.string(),
  /** Four-decimal grams, from the stored units; no price. */
  pureGoldG: z.string(),
  /** The piece's first photo (a file code); null when it has none. */
  photoFileId: z.string().nullable(),
  status: pieceStatus,
});

/** One picture of the set itself: the attachment (to remove it) and the file (for the signed link). */
export const setImage = z.object({ attachmentId: z.string(), fileId: z.string() });

export const setRecord = setItem.extend({ members: z.array(setMember), images: z.array(setImage) });

export const setOperations = {
  createSet: defineOperation({
    name: 'createSet',
    kind: 'create',
    input: z.object({ name: z.string().max(120), setTypeId: setTypeCode }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  listSets: defineOperation({
    name: 'listSets',
    kind: 'list',
    input: z.object({
      ...pageInput,
      status: setStatus.optional(),
      /** One set type, by its code (SET-T-001). */
      setTypeId: setTypeCode.optional(),
      /** Only sets with at least one piece of this product (a category, by its code, CAT-001). */
      categoryId: categoryCode.optional(),
      /** Part of the set's name or code, its type's name, or the tag or name of one of its pieces. */
      q: z.string().trim().max(60).optional(),
      /** The set's total pure gold, from and up to, in grams. */
      minPureG: weightG.optional(),
      maxPureG: weightG.optional(),
    }),
    result: pageResult(setItem),
    errors: ERROR_CODES,
  }),
  readSet: defineOperation({
    name: 'readSet',
    kind: 'read',
    input: z.object({ setId: setCode }),
    result: z.object({ ok: z.literal(true), set: setRecord }),
    errors: ERROR_CODES,
  }),
  /** Adds one in-stock piece that is in no other set. A piece already in the set changes nothing. */
  addPieceToSet: defineOperation({
    name: 'addPieceToSet',
    kind: 'command',
    input: z.object({ setId: setCode, tagNo }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** Takes one piece out of an open set, whatever its status. */
  removePieceFromSet: defineOperation({
    name: 'removePieceFromSet',
    kind: 'command',
    input: z.object({ setId: setCode, tagNo }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** Replaces one piece of an open set with another in one step; the new one must be in stock and in no set. */
  swapSetPiece: defineOperation({
    name: 'swapSetPiece',
    kind: 'command',
    input: z.object({ setId: setCode, removeTagNo: tagNo, addTagNo: tagNo }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /**
   * One stock-out for every piece of an open set, with the same fields as `stockOut` (the seller is
   * the signed-in person when left out; a lead needs every piece linked to it). The result is the
   * stock-out's code.
   */
  sellSet: defineOperation({
    name: 'sellSet',
    kind: 'command',
    input: z
      .object({
        setId: setCode,
        sellerId: z.string().trim().min(1).max(64).optional(),
        reference: z.string().max(200),
        invoiceNo: z.string().max(200),
        leadId: z.string().trim().min(1).max(64).optional(),
        customerId: z.string().trim().min(1).max(64).optional(),
      })
      .strict(),
    result: createdResult,
    errors: ERROR_CODES,
  }),
} as const;
