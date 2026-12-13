/**
 * The lead routing operations (EP-30). Spread into `contract`. `leadId` is the lead code
 * ("LD-2026-208"); a line is addressed by `lineNo`, its zero-based position in the lead. A link to
 * stock is a reference only: it never holds or changes the piece (BR-30-1). Weights cross as
 * four-decimal gram strings; no money field exists (pricing is off). Times are UTC ISO strings and
 * `neededBy` a shop date.
 */
import { z } from 'zod';
import { pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const leadId = z.string().trim().min(1);
const lineNo = z.number().int().min(0);
const state = z.enum(['needs_glance', 'opened', 'being_worked', 'converted', 'lost']);
const pieceStatus = z.enum(['draft', 'with_owner', 'stopped', 'in_stock', 'billed', 'scrapped']);
/** The piece a stock line is linked to, as the convert screen shows it. */
const linkedPiece = z.object({
  tagNo: z.string(),
  name: z.string(),
  kind: z.string().nullable(),
  grossG: z.string(),
  pureGoldG: z.string(),
  status: pieceStatus,
  /** Derived at read time: `sold` for a billed piece, `scrapped` for a scrapped one, else null (a stopped piece is not gone). */
  gone: z.enum(['sold', 'scrapped']).nullable(),
  /** The stock-out code that sold this piece for the lead, else null. */
  soldOn: z.string().nullable().optional(),
  /** True when the piece is sold but not through a stock-out made for this lead; it does not count toward the lead's conversion. */
  soldElsewhere: z.boolean().optional(),
  /** The sentence to show for a piece sold elsewhere ("Unlink it and link a new tag."), else null. */
  notice: z.string().nullable().optional(),
});
/** One step of a line's journey (shared/src/domain/lead-journey.ts). */
const journeyStep = z.object({
  key: z.string(),
  label: z.string(),
  state: z.enum(['done', 'now', 'todo', 'stopped']),
  at: z.string().nullable(),
  note: z.string().nullable(),
});
const routedBy = { routedAt: z.string().nullable(), routedByName: z.string().nullable() };
const lineRoute = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stock'), ...routedBy, piece: linkedPiece, pieces: z.array(linkedPiece).optional(), steps: z.array(journeyStep) }),
  z.object({
    kind: z.literal('make'),
    ...routedBy,
    steps: z.array(journeyStep),
    job: z.object({
      jobId: z.string(),
      status: z.string(),
      karigarName: z.string().nullable(),
      /** The work order's own title and figures, so the lead shows it without opening the job. No money field. */
      title: z.string().nullable(),
      /** Shop date (YYYY-MM-DD): the confirmed date, else the due date. */
      agreedDate: z.string().nullable(),
      goldIssuedG: z.string(),
    }),
  }),
]);
/** The lead as a routing command leaves it: its state and version, and how many of its lines have a route. */
const leadAfterRoute = z.object({
  leadId: z.string(),
  state,
  version: z.number().int(),
  routedCount: z.number().int(),
  lineCount: z.number().int(),
});
const routeResult = z.object({ ok: z.literal(true), lead: leadAfterRoute });
export const leadRoutingOperations = {
  readLeadRouting: defineOperation({
    name: 'readLeadRouting',
    kind: 'read',
    input: z.object({ leadId }),
    result: z.object({
      ok: z.literal(true),
      lead: z.object({
        leadId: z.string(),
        title: z.string(),
        customerName: z.string().nullable(),
        /** Shop date, YYYY-MM-DD. */
        neededBy: z.string().nullable(),
        state,
        version: z.number().int(),
        lineCount: z.number().int(),
        routedCount: z.number().int(),
        /** What the lead is: `stock` (stock lines only), `make` (make lines only), `mixed` (both, legacy), null with no route. */
        fulfilment: z.enum(['stock', 'make', 'mixed']).nullable().optional(),
        /** Lines with sold pieces at or above their quantity. */
        soldLineCount: z.number().int().optional(),
        /** In position order; `route` is null while the line is unrouted. */
        lines: z.array(
          z.object({
            lineNo: z.number().int(),
            name: z.string().nullable(),
            style: z.string().nullable(),
            qty: z.number().int().nullable(),
            approxWeightG: z.string().nullable(),
            route: lineRoute.nullable(),
          }),
        ),
      }),
    }),
    errors: ERROR_CODES,
  }),
  listLeadLineMatches: defineOperation({
    name: 'listLeadLineMatches',
    kind: 'list',
    input: z.object({ leadId, lineNo, ...pageInput }),
    /** In-stock pieces that look like the line, nearest in weight first, then by tag. */
    result: pageResult(
      z.object({
        tagNo: z.string(),
        name: z.string(),
        kind: z.string().nullable(),
        purity: z.string().nullable(),
        grossG: z.string(),
        pureGoldG: z.string(),
      }),
    ),
    errors: ERROR_CODES,
  }),
  linkLeadLineToStock: defineOperation({
    name: 'linkLeadLineToStock',
    kind: 'command',
    /**
     * Link one line to an in-stock piece by its tag (EP-30-S4); a line takes several pieces, up to its quantity. A reference only: the piece is not held,
     * locked or changed. The server reads the lead version itself under the lead row lock, so a screen
     * loaded earlier is refused with "That line has already been routed." instead of a conflict.
     */
    input: z.object({ leadId, lineNo, tagNo: z.string().trim().min(1) }),
    result: routeResult,
    errors: ERROR_CODES,
  }),
  unlinkLeadLine: defineOperation({
    name: 'unlinkLeadLine',
    kind: 'command',
    /** Clear the stock route of one line (EP-30-S7), or with `tagNo` one linked piece of it; a converted lead goes back to being worked. */
    input: z.object({ leadId, lineNo, tagNo: z.string().trim().min(1).optional() }),
    result: routeResult,
    errors: ERROR_CODES,
  }),
} as const;
