/**
 * Staff Today home (EP-31). The reads that build the home screen on the server: the ranked "needs
 * you now" cards, and the showcase figures, today's wishes and the piece search added with them.
 * Staff and owner only. Counts and four-decimal gram strings; no price or rupee field, no phone.
 */
import { z } from 'zod';
import { PIECE_STATES } from '../domain/piece-lifecycle.js';
import { WISH_OCCASIONS } from '../domain/wish-rules.js';
import { TODAY_ACTION_ROUTES, TODAY_CARD_KINDS, TODAY_CARD_TONES } from '../domain/today-home.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
/** One card. `key` is stable between reads (the parcel, problem or lead code); `action` is null for a job. */
export const todayCard = z.object({
  key: z.string(),
  kind: z.enum(TODAY_CARD_KINDS),
  tone: z.enum(TODAY_CARD_TONES),
  title: z.string(),
  detail: z.string(),
  action: z.object({ label: z.string(), route: z.enum(TODAY_ACTION_ROUTES), params: z.record(z.string(), z.string()) }).nullable(),
});
export const todayOperations = {
  /**
   * The cards of the "needs you now" list for the shop, in the decided order (leads first, then
   * oldest first, then key). Built from stopped and open parcels, open problems on jobs and
   * pieces, and leads near or past the SLA; at most 3 lead cards and one "more leads" card.
   */
  readTodayCards: defineOperation({
    name: 'readTodayCards',
    kind: 'read',
    input: z.object({}),
    result: z.object({ ok: z.literal(true), cards: z.array(todayCard) }),
    errors: ERROR_CODES,
  }),
  /**
   * The showcase figures under "THE SHOWCASE RIGHT NOW" and "GOLD OUT TODAY": pure gold on the
   * floor, pieces you can sell, pieces held back, and the pieces billed since midnight in Asia/Kolkata
   * with their pure gold. Counts and four-decimal gram strings only.
   */
  readShowcaseFigures: defineOperation({
    name: 'readShowcaseFigures',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      pureGoldOnFloorG: z.string(),
      sellableCount: z.number().int(),
      heldBackCount: z.number().int(),
      piecesOutTodayCount: z.number().int(),
      goldOutTodayG: z.string(),
    }),
    errors: ERROR_CODES,
  }),
  /**
   * Today's birthdays and anniversaries not yet wished, for "SAY HAPPY BIRTHDAY". One row per
   * customer and occasion: id, name, group, occasion and one line ("VIP Bridal · last bought
   * Polki kada"). No phone, date or consent text.
   */
  listWishesDueToday: defineOperation({
    name: 'listWishesDueToday',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      count: z.number().int(),
      items: z.array(
        z.object({
          /** The customer's code, e.g. CU-001. */
          customerId: z.string(),
          name: z.string(),
          group: z.string(),
          occasion: z.enum(WISH_OCCASIONS),
          line: z.string(),
        }),
      ),
    }),
    errors: ERROR_CODES,
  }),
  /**
   * The piece search of the home screen: the exact tag (any case), else the exact HUID, else the
   * first piece whose name contains the term. Every status is searched. Null when nothing matches.
   */
  findPieceByTerm: defineOperation({
    name: 'findPieceByTerm',
    kind: 'read',
    input: z.object({ term: z.string().trim().min(1).max(64) }),
    result: z.object({
      ok: z.literal(true),
      piece: z
        .object({
          tagNo: z.string(),
          name: z.string(),
          status: z.enum(PIECE_STATES),
          grossG: z.string(),
          stoneG: z.string(),
          pureGoldG: z.string(),
        })
        .nullable(),
    }),
    errors: ERROR_CODES,
  }),
} as const;
