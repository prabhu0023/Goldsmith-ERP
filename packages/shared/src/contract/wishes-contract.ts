/**
 * Wishes (EP-33). Staff and owner read today's and tomorrow's birthdays and anniversaries and send
 * a wish now; the 9 am run sends the rest through the same server path. The server decides each
 * row's consent line and action; the browser only shows them. No price, rupee or weight field
 * (BR-33-7).
 */
import { z } from 'zod';
import { WISH_OCCASIONS, WISH_STATUSES } from '../domain/wish-rules.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const wishSummary = z.object({
  /** The wish code, e.g. WS-2026-00001. */
  id: z.string(),
  status: z.enum(WISH_STATUSES),
  /** UTC ISO; null until the provider accepted it. */
  sentAt: z.string().nullable(),
  /** The same moment in Asia/Kolkata with its offset. */
  sentAtLocal: z.string().nullable(),
  failureReason: z.string().nullable(),
  senderName: z.string().nullable(),
});
const queueItem = z.object({
  /** The customer's code, e.g. CU-001. */
  customerId: z.string(),
  name: z.string(),
  occasion: z.enum(WISH_OCCASIONS),
  when: z.enum(['today', 'tomorrow']),
  group: z.string(),
  groupLine: z.string(),
  pieceCount: z.number().int(),
  lastPieceName: z.string().nullable(),
  optedIn: z.boolean(),
  consentLine: z.string(),
  action: z.enum(['send_now', 'preview', 'call_instead', 'sent']),
  /** The stored phone, only on call_instead rows (EP-33-S6). */
  phone: z.string().nullable(),
  /** This year's wish for this customer and occasion, if any. */
  wish: wishSummary.nullable(),
});
export const SEND_WISH_OUTCOMES = ['queued', 'already_wished', 'skipped_not_opted_in', 'refused'] as const;
export const wishOperations = {
  listWishesQueue: defineOperation({
    name: 'listWishesQueue',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      /** YYYY-MM-DD in Asia/Kolkata. */
      today: z.string(),
      tomorrow: z.string(),
      autoSend: z.boolean(),
      count: z.number().int(),
      items: z.array(queueItem),
    }),
    errors: ERROR_CODES,
  }),
  sendWishes: defineOperation({
    name: 'sendWishes',
    kind: 'command',
    input: z.object({
      items: z
        .array(z.object({ customerId: z.string().trim().min(1), occasion: z.enum(WISH_OCCASIONS) }))
        .min(1)
        .max(200),
      /** The wish sender slot; the default slot (or EP-12's default sender) when unset. */
      senderSlot: z.union([z.literal(1), z.literal(2)]).optional(),
    }),
    result: z.object({
      ok: z.literal(true),
      /** One per item, in input order. */
      results: z.array(
        z.object({
          customerId: z.string(),
          occasion: z.enum(WISH_OCCASIONS),
          outcome: z.enum(SEND_WISH_OUTCOMES),
          message: z.string().nullable(),
          wishId: z.string().nullable(),
        }),
      ),
    }),
    errors: ERROR_CODES,
  }),
} as const;
