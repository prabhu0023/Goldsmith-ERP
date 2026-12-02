/**
 * Wishes (EP-33). Staff and owner read today's and tomorrow's birthdays and anniversaries and send
 * a wish now; the 9 am run sends the rest through the same server path. The owner sets the two
 * wish senders and the message per occasion; everyone on the shop floor previews a wish and
 * reads today's sent list with delivery receipts. The server decides each
 * row's consent line and action; the browser only shows them. No price, rupee or weight field
 * (BR-33-7).
 */
import { z } from 'zod';
import { TEMPLATE_STATUSES } from '../domain/whatsapp-rules.js';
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
const senderSlot = z.union([z.literal(1), z.literal(2)]);
/** The Meta review state of a wish message version; not_registered when EP-12 has no row for it. */
export const WISH_TEMPLATE_APPROVALS = [...TEMPLATE_STATUSES, 'not_registered'] as const;
const wishIdentity = z.object({
  /** The EP-12 sender identity's display name (WHATSAPP_SENDERS); the phone is never returned. */
  name: z.string(),
  wishSlot: senderSlot.nullable(),
  /** The name the shop shows for this number on wishes. */
  wishDisplayName: z.string().nullable(),
  active: z.boolean(),
  isDefault: z.boolean(),
});
const wishTemplateView = z.object({
  occasion: z.enum(WISH_OCCASIONS),
  /** The newest version's text, with {name}. */
  text: z.string(),
  version: z.number().int(),
  approval: z.enum(WISH_TEMPLATE_APPROVALS),
  rejectionReason: z.string().nullable(),
  /** The newest approved version, which the sends use; null when none is approved. */
  sendingVersion: z.number().int().nullable(),
  sendingText: z.string().nullable(),
  editedBy: z.string().nullable(),
  /** UTC ISO. */
  editedAt: z.string(),
});
const sentWish = z.object({
  /** The wish code, e.g. WS-2026-00001. */
  id: z.string(),
  customerId: z.string(),
  customerName: z.string(),
  occasion: z.enum(WISH_OCCASIONS),
  senderName: z.string().nullable(),
  /** The person who pressed Send now, or "System" for the 9 am run. */
  sentBy: z.string(),
  status: z.enum(WISH_STATUSES),
  queuedAt: z.string(),
  sentAt: z.string().nullable(),
  sentAtLocal: z.string().nullable(),
  failureReason: z.string().nullable(),
  templateVersion: z.number().int().nullable(),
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
  readWishSetup: defineOperation({
    name: 'readWishSetup',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      senders: z.object({
        /** Send it back with Update Sender identities; a stale one is refused (409). */
        version: z.number().int().min(0),
        identities: z.array(wishIdentity),
      }),
      templates: z.array(wishTemplateView),
    }),
    errors: ERROR_CODES,
  }),
  updateWishSenders: defineOperation({
    name: 'updateWishSenders',
    kind: 'command',
    input: z.object({
      /** The senders version the caller read (Read Wish setup). */
      version: z.number().int().min(0),
      slots: z
        .array(
          z.object({
            slot: senderSlot,
            /** An EP-12 sender identity's display name. */
            identity: z.string().trim().min(1).max(200),
            displayName: z.string().trim().min(1).max(60),
            active: z.boolean(),
          }),
        )
        .min(1)
        .max(2),
      defaultSlot: senderSlot,
    }),
    result: z.object({ ok: z.literal(true), version: z.number().int().min(0) }),
    errors: ERROR_CODES,
  }),
  updateWishTemplate: defineOperation({
    name: 'updateWishTemplate',
    kind: 'command',
    input: z.object({
      occasion: z.enum(WISH_OCCASIONS),
      /** The message with {name} once; English, no price (BR-33-7). */
      text: z.string().trim().min(1).max(1024),
    }),
    /** The new version, registered with WhatsApp and pending approval. */
    result: z.object({ ok: z.literal(true), version: z.number().int().min(1) }),
    errors: ERROR_CODES,
  }),
  readWishPreview: defineOperation({
    name: 'readWishPreview',
    kind: 'read',
    input: z.object({
      /** The customer's code, e.g. CU-001. */
      customerId: z.string().trim().min(1),
      occasion: z.enum(WISH_OCCASIONS),
      senderSlot: senderSlot.optional(),
    }),
    result: z.object({
      ok: z.literal(true),
      /** The message as the customer reads it. */
      text: z.string(),
      firstName: z.string(),
      senderName: z.string().nullable(),
      templateVersion: z.number().int(),
      /** True when no version is approved yet; the text is then the newest version's. */
      waitingForApproval: z.boolean(),
    }),
    errors: ERROR_CODES,
  }),
  listSentWishes: defineOperation({
    name: 'listSentWishes',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      /** Today, YYYY-MM-DD in Asia/Kolkata. */
      date: z.string(),
      /** Wishes sent or delivered today. */
      todayCount: z.number().int(),
      items: z.array(sentWish),
    }),
    errors: ERROR_CODES,
  }),
} as const;
