/**
 * The design master (EP-15-S10, S11; G3 decided: a design is a record made by hand). Owner and
 * staff create designs and set a piece's design; only the owner renames, changes or retires one.
 * `designId` is the design code ("DS-001"); categories and styles go by their list codes. A design
 * has no weight fields: weights are typed by hand on each piece (BR-15-1, D9).
 */
import { z } from 'zod';
import { categoryCode, createdResult, designCode, okResult, pageInput, pageResult, styleCode } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const version = z.number().int().min(1);
const karigarCode = z.string().trim().min(1);
const imageFileIds = z.array(z.string().trim().min(1)).max(10);
const designStatus = z.enum(['active', 'retired']);
const entryRef = z.object({ id: z.string(), name: z.string() });
export const designItem = z.object({
  id: z.string(),
  name: z.string(),
  category: entryRef,
  style: entryRef,
  maker: entryRef.nullable(),
  imageFileIds: z.array(z.string()),
  status: designStatus,
  version: z.number().int(),
  inStock: z.number().int(),
  billed: z.number().int(),
  /** Lead items that point at this design. */
  askedCount: z.number().int(),
  /** When the earliest of those leads arrived, for "since July"; null when never asked for. */
  firstAskedAt: z.iso.datetime().nullable(),
  /** No piece in stock, and at least one piece has been in stock. */
  soldOut: z.boolean(),
});
/** A card under "Sold out" on stock (EP-22-S9): the design and its most recent piece. */
export const soldOutDesign = z.object({
  designId: z.string(),
  name: z.string(),
  /** Tag, purity and style of the design's most recent piece. */
  lastTagNo: z.string(),
  purity: z.string().nullable(),
  style: z.string().nullable(),
  askedCount: z.number().int(),
  firstAskedAt: z.iso.datetime().nullable(),
  /** The maker of that piece, by karigar code; null when there is none or they are no longer active. */
  reorderFrom: entryRef.nullable(),
  version: z.number().int(),
});
export const designOperations = {
  createDesign: defineOperation({
    name: 'createDesign',
    kind: 'create',
    input: z.object({
      name: z.string(),
      categoryId: categoryCode,
      styleId: styleCode,
      makerKarigarId: karigarCode.optional(),
      imageFileIds: imageFileIds.optional(),
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  /** Owner only. A key left out keeps its value; `makerKarigarId: null` removes the maker. */
  updateDesign: defineOperation({
    name: 'updateDesign',
    kind: 'command',
    input: z.object({
      designId: designCode,
      version,
      name: z.string().optional(),
      categoryId: categoryCode.optional(),
      styleId: styleCode.optional(),
      makerKarigarId: karigarCode.nullable().optional(),
      imageFileIds: imageFileIds.optional(),
      status: designStatus.optional(),
    }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  /** Point a piece at a design (or at none); the piece's own category and style are unchanged. */
  setPieceDesign: defineOperation({
    name: 'setPieceDesign',
    kind: 'command',
    input: z.object({ tagNo: z.string().trim().min(1), designId: designCode.nullable(), version }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  readDesign: defineOperation({
    name: 'readDesign',
    kind: 'read',
    input: z.object({ designId: designCode }),
    result: z.object({ ok: z.literal(true), design: designItem }),
    errors: ERROR_CODES,
  }),
  /** Designs by code; `name` matches part of the name ignoring case, for suggesting a design. */
  listDesigns: defineOperation({
    name: 'listDesigns',
    kind: 'list',
    input: z.object({
      ...pageInput,
      name: z.string().trim().min(1).max(120).optional(),
      styleId: styleCode.optional(),
      status: designStatus.optional(),
    }),
    result: pageResult(designItem),
    errors: ERROR_CODES,
  }),
  /** Active designs that are sold out ("Sold out · 9" on stock). */
  countSoldOutDesigns: defineOperation({
    name: 'countSoldOutDesigns',
    kind: 'read',
    input: z.object({}),
    result: z.object({ ok: z.literal(true), count: z.number().int() }),
    errors: ERROR_CODES,
  }),
  /** Active sold-out designs, most recent piece first ("Sold out" chip, EP-22-S9). */
  listSoldOutDesigns: defineOperation({
    name: 'listSoldOutDesigns',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(soldOutDesign),
    errors: ERROR_CODES,
  }),
} as const;
