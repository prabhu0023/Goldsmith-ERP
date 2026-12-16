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
/** The chips on the stock screen. */
export const STOCK_FILTERS = ['can_sell', 'with_qc', 'billed'] as const;
export type StockFilter = (typeof STOCK_FILTERS)[number];
/** Pure gold weight bands of the stock filter, in grams: the lower bound is included, the upper one is not. */
export const WEIGHT_BANDS = [
  { id: 'under_5', label: 'Under 5 g', minG: 0, maxG: 5 },
  { id: '5_10', label: '5 to 10 g', minG: 5, maxG: 10 },
  { id: '10_25', label: '10 to 25 g', minG: 10, maxG: 25 },
  { id: '25_50', label: '25 to 50 g', minG: 25, maxG: 50 },
  { id: '50_100', label: '50 to 100 g', minG: 50, maxG: 100 },
  { id: '100_200', label: '100 to 200 g', minG: 100, maxG: 200 },
  { id: '200_300', label: '200 to 300 g', minG: 200, maxG: 300 },
  { id: '300_400', label: '300 to 400 g', minG: 300, maxG: 400 },
  { id: 'over_400', label: '400 g and over', minG: 400, maxG: null },
] as const;
export type WeightBand = (typeof WEIGHT_BANDS)[number]['id'];
/** How recent a piece's list time must be ("Added within"), in days. */
export const ADDED_WITHIN = [
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '90d', label: 'Last 90 days', days: 90 },
] as const;
export type AddedWithin = (typeof ADDED_WITHIN)[number]['id'];
/** The HUID filter: pieces that have one, or have none. */
export const HUID_FILTERS = [
  { id: 'with', label: 'Has HUID' },
  { id: 'without', label: 'No HUID' },
] as const;
export type HuidFilter = (typeof HUID_FILTERS)[number]['id'];
const ids = <T extends readonly { id: string }[]>(list: T) => list.map((x) => x.id) as [T[number]['id'], ...T[number]['id'][]];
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
   * the tag or HUID by its end (ignoring case), or part of the name or collection. `category`,
   * `purity`, `collection`, `weight`, `within` and `huid` narrow the list further (all must hold);
   * `counts` and `facets` (the distinct values the three text filters can offer) ignore them and `q`.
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
      /** The category name (or the piece's kind when it has no category), matched exactly. */
      category: z.string().trim().min(1).max(80).optional(),
      /** The purity text the card shows ("22K"), matched exactly. */
      purity: z.string().trim().min(1).max(80).optional(),
      /** The collection name, matched exactly (`q` still matches part of it). */
      collection: z.string().trim().min(1).max(80).optional(),
      /** A pure gold weight band (gross minus stones). */
      weight: z.enum(ids(WEIGHT_BANDS)).optional(),
      /** Only pieces whose list time (in stock, tagged or sold, by chip) is within this many days. */
      within: z.enum(ids(ADDED_WITHIN)).optional(),
      /** Only pieces with, or without, a HUID. */
      huid: z.enum(ids(HUID_FILTERS)).optional(),
    }),
    result: pageResult(pieceCard).extend({
      facets: z.object({
        categories: z.array(z.string()),
        purities: z.array(z.string()),
        collections: z.array(z.string()),
      }),
      counts: z.object({
        canSell: z.number().int(),
        withQc: z.number().int(),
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
