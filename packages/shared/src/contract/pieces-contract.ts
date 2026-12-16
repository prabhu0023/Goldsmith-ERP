/**
 * Piece reads (EP-08, FU-013; EP-22-S3, S4, S5, S10). `readPiece` gives the web a permission-checked
 * read of one piece by its tag number, with its facts and history for the piece drawer, so the
 * live entity cache has a real fetch when a `piece.*` event arrives. `listPieces` is the stock
 * screen's list with its chip counts, and `readStockTotals` the pure gold on the floor. Weights
 * are four-decimal gram strings; there is no price field (pricing is off in v1).
 */
import { z } from 'zod';
import { pageInput, pageResult } from './contract-fields.js';
import { pieceStone } from './parcels-contract.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const pieceStatus = z.enum(['draft', 'with_owner', 'stopped', 'in_stock', 'on_approval', 'billed', 'scrapped']);
const codeAndName = z.object({ id: z.string(), name: z.string() });
export const piece = z.object({
  tagNo: z.string(),
  name: z.string(),
  kind: z.string().nullable(),
  /** The sub-type name within the category, when one was chosen. */
  subType: z.string().nullable(),
  collection: z.string().nullable(),
  style: z.string().nullable(),
  purity: z.string().nullable(),
  huid: z.string().nullable(),
  grossG: z.string(),
  stoneG: z.string(),
  /** Gross minus stones, from integer units. */
  pureGoldG: z.string(),
  stoneCount: z.number().int().nullable(),
  /** The stones by type, in slip order, and the wax weight. */
  stones: z.array(pieceStone),
  waxG: z.string().nullable(),
  size: z.string().nullable(),
  status: pieceStatus,
  version: z.number().int(),
  inStockAt: z.iso.datetime().nullable(),
  soldAt: z.iso.datetime().nullable(),
  /** Asia/Kolkata days from entering stock to today (to the sale for a billed piece); null when never in stock. */
  daysInStock: z.number().int().nullable(),
  /** The karigar who made it, by code ("KG-02"). */
  madeBy: codeAndName.nullable(),
  /** The parcel it came in with, by code ("BATCH-2026-041"). */
  parcelId: z.string().nullable(),
  /** Its design, by code ("DS-001"). */
  designId: z.string().nullable(),
  /** Order copies made from its design; null when the piece has no design. */
  reorderCount: z.number().int().nullable(),
  /** Who sold it: the seller of its stock-out, else the actor of its move to billed; null unless billed. */
  soldBy: z.string().nullable(),
  /** The stock-out that billed it, with its tax invoice number (no amount); null unless billed. */
  stockOut: z.object({ id: z.string(), invoiceNo: z.string() }).nullable(),
  /** The set the piece belongs to (open, or sold with it); null or absent when it is in no set. */
  set: z.object({ id: z.string(), name: z.string(), status: z.enum(['open', 'sold']) }).nullable().optional(),
  /** The pending scrap request on a parked piece (EP-27); null when there is none. */
  scrapRequest: z.object({ id: z.string(), requestedBy: z.string(), requestedAt: z.iso.datetime() }).nullable(),
  /** Photo file codes in order. */
  photoFileIds: z.array(z.string()),
  /** Applied edits, oldest first. */
  edits: z.array(
    z.object({
      field: z.string(),
      before: z.string(),
      after: z.string(),
      askedBy: z.string().nullable(),
      at: z.iso.datetime().nullable(),
    }),
  ),
  /** State moves, oldest first. */
  history: z.array(
    z.object({ from: pieceStatus, to: pieceStatus, by: z.string(), at: z.iso.datetime(), reason: z.string().nullable() }),
  ),
  note: z.string().nullable(),
});
/** One card on the stock screen. */
export const pieceCard = z.object({
  tagNo: z.string(),
  name: z.string(),
  purity: z.string().nullable(),
  style: z.string().nullable(),
  collection: z.string().nullable(),
  huid: z.string().nullable(),
  status: pieceStatus,
  version: z.number().int(),
  grossG: z.string(),
  stoneG: z.string(),
  pureGoldG: z.string(),
  inStockAt: z.iso.datetime().nullable(),
  soldAt: z.iso.datetime().nullable(),
  /** The first photo's file code. */
  photoFileId: z.string().nullable(),
  /** The set the piece is in, so a picker can say so; null or absent when it is in none. */
  set: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
});
/** The chips on the stock screen; "Sold out" lists designs (listSoldOutDesigns). */
export const STOCK_FILTERS = ['can_sell', 'with_qc', 'billed'] as const;
export type StockFilter = (typeof STOCK_FILTERS)[number];
export const pieceOperations = {
  readPiece: defineOperation({
    name: 'readPiece',
    kind: 'read',
    input: z.object({ tagNo: z.string().trim().min(1) }),
    result: z.object({ ok: z.literal(true), piece }),
    errors: ERROR_CODES,
  }),
  /**
   * Pieces under one chip, newest first, with every chip's count for the whole shop. `q` matches
   * the tag or HUID by its end (ignoring case), or part of the name or collection.
   */
  listPieces: defineOperation({
    name: 'listPieces',
    kind: 'list',
    input: z.object({
      ...pageInput,
      filter: z.enum(STOCK_FILTERS).default('can_sell'),
      q: z.string().trim().max(60).optional(),
      /** Match the tag or HUID anywhere in it, not only by its end: for a picker that suggests while the person types. */
      anywhere: z.boolean().optional(),
    }),
    result: pageResult(pieceCard).extend({
      counts: z.object({
        canSell: z.number().int(),
        withQc: z.number().int(),
        soldOut: z.number().int(),
        billed: z.number().int(),
      }),
    }),
    errors: ERROR_CODES,
  }),
  /** In-stock pieces and the sum of their pure gold ("42 pieces you can sell · 1,847.2000 g"). */
  readStockTotals: defineOperation({
    name: 'readStockTotals',
    kind: 'read',
    input: z.object({}),
    result: z.object({ ok: z.literal(true), inStockCount: z.number().int(), pureGoldG: z.string() }),
    errors: ERROR_CODES,
  }),
} as const;
