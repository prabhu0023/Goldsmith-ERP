/**
 * Staff Today home (EP-31). The reads that build the home screen on the server: the ranked "needs
 * you now" cards, and the showcase figures, today's wishes and the piece search added with them.
 * Staff and owner only. Counts and four-decimal gram strings; no price or rupee field, no phone.
 */
import { z } from 'zod';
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
} as const;
