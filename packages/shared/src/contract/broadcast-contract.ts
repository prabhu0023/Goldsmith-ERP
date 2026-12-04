/**
 * Broadcasts (EP-34). Staff and owner count an audience, pick one of the fixed approved message
 * texts (Option A: the text is not edited and {name} is the only variable), attach in-stock
 * pieces, keep a draft and preview it as one real recipient reads it. The audience is resolved on
 * the server by one function, so the count on screen and a send use the same rule. A count
 * returns numbers only, never a name or a phone. No price, rupee or value field (BR-34-4).
 */
import { z } from 'zod';
import { AUDIENCES, BROADCAST_MESSAGES, BROADCAST_STATUSES, SHOP_LOCAL_DATE_TIME, SHOWCASE_NO_PRICE_LINE, SHOWCASE_STATUSES } from '../domain/broadcast-rules.js';
import { pageInput, pageResult, weightG } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
import { WISH_TEMPLATE_APPROVALS } from './wishes-contract.js';

const audience = z.enum(AUDIENCES);
/** A piece is named by its tag, e.g. TAG-8841. */
const pieceTag = z.string().trim().min(1).max(40);
/** The most pieces one broadcast can carry. */
export const BROADCAST_MAX_PIECES = 50;
const audienceCount = z.object({ audience, reachable: z.number().int(), skipped: z.number().int() });
const templateView = z.object({
  /** The template code: festive, new or blank. */
  id: z.string(),
  label: z.string(),
  /** The fixed text with {name}. */
  text: z.string(),
  approval: z.enum(WISH_TEMPLATE_APPROVALS),
  /** "Waiting for WhatsApp approval" until the template is approved. */
  approvalLine: z.string(),
  selectable: z.boolean(),
});
const shareablePiece = z.object({
  /** The tag, e.g. TAG-8841. */
  id: z.string(),
  name: z.string(),
  purity: z.string().nullable(),
  style: z.string().nullable(),
  collection: z.string().nullable(),
  /** Gross minus stones, from integer units, four decimals. */
  pureGoldG: z.string(),
  /** The first photo's file code; the web asks for a signed link. */
  photoFileId: z.string().nullable(),
  status: z.literal('in_stock'),
});
const draftPiece = z.object({
  id: z.string(),
  name: z.string(),
  purity: z.string().nullable(),
  pureGoldG: z.string(),
  photoFileId: z.string().nullable(),
  /** The piece's state now; a piece sold since it was attached shows here. */
  status: z.string(),
});
/** The most pieces one showcase can carry. */
export const SHOWCASE_MAX_PIECES = 50;
const optedInCustomer = z.object({
  /** The customer code, e.g. CU-002. */
  id: z.string(),
  name: z.string(),
  group: z.string(),
});
export const broadcastOperations = {
  countAudience: defineOperation({
    name: 'countAudience',
    kind: 'read',
    input: z.object({ audience: audience.optional() }),
    result: z.object({
      ok: z.literal(true),
      /** Everyone and each stored group: opted-in customers and those skipped for not being opted in. */
      audiences: z.array(audienceCount),
      /** The asked audience's numbers; null when none was asked. */
      selected: audienceCount.nullable(),
    }),
    errors: ERROR_CODES,
  }),
  listBroadcastTemplates: defineOperation({
    name: 'listBroadcastTemplates',
    kind: 'read',
    input: z.object({}),
    result: z.object({ ok: z.literal(true), items: z.array(templateView) }),
    errors: ERROR_CODES,
  }),
  listShareablePieces: defineOperation({
    name: 'listShareablePieces',
    kind: 'list',
    input: z.object({
      ...pageInput,
      /** Part of the name, style, collection or tag. */
      q: z.string().trim().max(60).optional(),
      style: z.string().trim().max(60).optional(),
      collection: z.string().trim().max(60).optional(),
      tag: z.string().trim().max(40).optional(),
      minWeightG: weightG.optional(),
      maxWeightG: weightG.optional(),
    }),
    result: pageResult(shareablePiece),
    errors: ERROR_CODES,
  }),
  createBroadcastDraft: defineOperation({
    name: 'createBroadcastDraft',
    // A command, not a create: it is exempt from the audit (S5, draft edits are not audited) and only
    // commands may be exempt. A repeated call makes another draft, which sends nothing.
    kind: 'command',
    input: z.object({
      audience,
      /** A template code from List Message templates. */
      templateId: z.string().trim().min(1).max(40).optional(),
      pieceIds: z.array(pieceTag).max(BROADCAST_MAX_PIECES).optional(),
    }),
    /** `id` is the broadcast code, e.g. BC-2026-0001. */
    result: z.object({ ok: z.literal(true), id: z.string() }),
    errors: ERROR_CODES,
  }),
  updateBroadcastDraft: defineOperation({
    name: 'updateBroadcastDraft',
    kind: 'command',
    input: z.object({
      broadcastId: z.string().trim().min(1).max(40),
      /** The draft's version as read; an older one is refused (409). */
      version: z.number().int().min(1),
      audience: audience.optional(),
      templateId: z.string().trim().min(1).max(40).optional(),
      /** The whole list of attached pieces, in order; it replaces the one stored. */
      pieceIds: z.array(pieceTag).max(BROADCAST_MAX_PIECES).optional(),
    }),
    result: z.object({ ok: z.literal(true), version: z.number().int() }),
    errors: ERROR_CODES,
  }),
  readBroadcastDraft: defineOperation({
    name: 'readBroadcastDraft',
    kind: 'read',
    input: z.object({ broadcastId: z.string().trim().min(1).max(40) }),
    result: z.object({
      ok: z.literal(true),
      id: z.string(),
      status: z.enum(BROADCAST_STATUSES),
      version: z.number().int(),
      /** Null for a draft made from the ageing alert until someone picks who it goes to. */
      audience: audience.nullable(),
      template: templateView.nullable(),
      /** The stored message with {name}; empty until a template is picked. */
      text: z.string(),
      pieces: z.array(draftPiece),
      /** The pure gold of the attached pieces, four decimals. */
      totalPureGoldG: z.string(),
      /** ISO 8601 UTC while the broadcast is scheduled, else null (EP-34-S10 AC1). */
      scheduledFor: z.string().nullable(),
    }),
    errors: ERROR_CODES,
  }),
  readLatestBroadcast: defineOperation({
    name: 'readLatestBroadcast',
    kind: 'read',
    input: z.object({}),
    /** `id` is the code of the shop's newest broadcast that left the draft state (scheduled, sending, sent or failed), or null when there is none. */
    result: z.object({ ok: z.literal(true), id: z.string().nullable() }),
    errors: ERROR_CODES,
  }),
  readBroadcastPreview: defineOperation({
    name: 'readBroadcastPreview',
    kind: 'read',
    input: z.object({ broadcastId: z.string().trim().min(1).max(40) }),
    result: z.object({
      ok: z.literal(true),
      /** The shop's business account name. */
      senderName: z.string(),
      /** The message for one real recipient, {name} filled in. */
      text: z.string(),
      firstName: z.string(),
      /** Opted-in customers the audience reaches now. */
      reachable: z.number().int(),
      hasPieces: z.boolean(),
      /** True while the Meta template this draft would send is not approved. */
      waitingForApproval: z.boolean(),
      nobodyWillReceive: z.boolean(),
    }),
    errors: ERROR_CODES,
  }),
  sendBroadcast: defineOperation({
    name: 'sendBroadcast',
    kind: 'create',
    input: z.object({
      broadcastId: z.string().trim().min(1).max(40),
      /** The draft's version as read; an older one is refused (409). */
      version: z.number().int().min(1),
    }),
    /** `id` is the broadcast code, e.g. BC-2026-0001; a repeat with the same Idempotency-Key answers the same. */
    result: z.object({ ok: z.literal(true), id: z.string() }),
    errors: ERROR_CODES,
  }),
  scheduleBroadcast: defineOperation({
    name: 'scheduleBroadcast',
    kind: 'command',
    input: z.object({
      broadcastId: z.string().trim().min(1).max(40),
      version: z.number().int().min(1),
      /** The shop-local date and time (Asia/Kolkata), YYYY-MM-DDTHH:mm. (`at` is a server-set key, so it is `sendAt`.) */
      sendAt: z.string().trim().regex(SHOP_LOCAL_DATE_TIME, 'Pick a date and time.'),
    }),
    result: z.object({ ok: z.literal(true), version: z.number().int(), scheduledFor: z.string() }),
    errors: ERROR_CODES,
  }),
  cancelScheduledBroadcast: defineOperation({
    name: 'cancelScheduledBroadcast',
    kind: 'command',
    input: z.object({ broadcastId: z.string().trim().min(1).max(40) }),
    result: z.object({ ok: z.literal(true), version: z.number().int() }),
    errors: ERROR_CODES,
  }),
  readBroadcastStatus: defineOperation({
    name: 'readBroadcastStatus',
    kind: 'read',
    input: z.object({ broadcastId: z.string().trim().min(1).max(40) }),
    result: z.object({
      ok: z.literal(true),
      status: z.enum(BROADCAST_STATUSES),
      recipientCount: z.number().int(),
      skippedCount: z.number().int(),
      /** Handed to WhatsApp, including those delivered or read. */
      sent: z.number().int(),
      delivered: z.number().int(),
      /** Opened is the provider's read receipt; a customer who turns read receipts off is not counted. */
      opened: z.number().int(),
      replied: z.number().int(),
      failed: z.number().int(),
      /** Each distinct failure reason with how many recipients it hit. */
      failedReasons: z.array(z.object({ reason: z.string(), count: z.number().int() })),
      replies: z.array(
        z.object({
          customerId: z.string(),
          customerName: z.string(),
          leadId: z.string().nullable(),
          /** ISO 8601 UTC. */
          repliedAt: z.string(),
        }),
      ),
    }),
    errors: ERROR_CODES,
  }),
  createBroadcastFromAgeingAlert: defineOperation({
    name: 'createBroadcastFromAgeingAlert',
    // A command, not a create: the draft sends nothing and writes no audit entry, and only commands may be exempt.
    kind: 'command',
    input: z.object({}),
    /** `id` is the broadcast code; `leftOutTags` are aged pieces the draft could not carry (more than the limit). */
    result: z.object({ ok: z.literal(true), id: z.string(), leftOutTags: z.array(z.string()) }),
    errors: ERROR_CODES,
  }),
  createShowcaseDraft: defineOperation({
    name: 'createShowcaseDraft',
    // A command, not a create: the draft sends nothing and writes no audit entry, and only commands may be exempt.
    kind: 'command',
    input: z.object({ pieceIds: z.array(pieceTag).max(SHOWCASE_MAX_PIECES) }),
    /** `id` is the showcase code, e.g. SC-2026-0001. */
    result: z.object({ ok: z.literal(true), id: z.string() }),
    errors: ERROR_CODES,
  }),
  updateShowcaseDraft: defineOperation({
    name: 'updateShowcaseDraft',
    kind: 'command',
    input: z.object({
      showcaseId: z.string().trim().min(1).max(40),
      /** The draft's version as read; an older one is refused (409). */
      version: z.number().int().min(1),
      /** The whole list of pieces, in order; it replaces the one stored. */
      pieceIds: z.array(pieceTag).max(SHOWCASE_MAX_PIECES),
    }),
    result: z.object({ ok: z.literal(true), version: z.number().int() }),
    errors: ERROR_CODES,
  }),
  readShowcaseDraft: defineOperation({
    name: 'readShowcaseDraft',
    kind: 'read',
    input: z.object({ showcaseId: z.string().trim().min(1).max(40) }),
    result: z.object({
      ok: z.literal(true),
      id: z.string(),
      status: z.enum(SHOWCASE_STATUSES),
      version: z.number().int(),
      pieces: z.array(draftPiece.extend({ style: z.string().nullable(), collection: z.string().nullable() })),
      /** The pure gold of the pieces, four decimals, made from an integer sum. */
      totalPureGoldG: z.string(),
      /** "no price shown": the line that goes with the total. */
      noPriceLine: z.literal(SHOWCASE_NO_PRICE_LINE),
      /** The group a sent showcase went to; null for a draft or a showcase sent to one person. */
      audience: audience.nullable(),
      /** The one customer a sent showcase went to; null otherwise. No phone. */
      customer: z.object({ id: z.string(), name: z.string() }).nullable(),
      /** When the public link ends (ISO 8601 UTC); null when no link was made. Never the link itself. */
      linkExpiresAt: z.string().nullable(),
      /** When the link was revoked (ISO 8601 UTC); null when it was not. */
      linkRevokedAt: z.string().nullable(),
    }),
    errors: ERROR_CODES,
  }),
  sendShowcase: defineOperation({
    name: 'sendShowcase',
    kind: 'create',
    input: z.object({
      showcaseId: z.string().trim().min(1).max(40),
      /** The draft's version as read; an older one is refused (409). */
      version: z.number().int().min(1),
      to: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('one'), customerId: z.string().trim().min(1).max(40) }),
        z.object({ kind: z.literal('audience'), audience }),
      ]),
    }),
    /** `id` is the showcase code; a repeat with the same Idempotency-Key answers the same. */
    result: z.object({ ok: z.literal(true), id: z.string() }),
    errors: ERROR_CODES,
  }),
  createShowcaseLink: defineOperation({
    name: 'createShowcaseLink',
    // A command, not a create: a repeat with an Idempotency-Key would replay only the id, and this answer carries the address.
    kind: 'command',
    input: z.object({
      showcaseId: z.string().trim().min(1).max(40),
      /** The showcase's version as read; an older one is refused (409). */
      version: z.number().int().min(1),
    }),
    /** `id` is the showcase code. `url` is in this answer only (never stored); `expiresAt` is ISO 8601 UTC. */
    result: z.object({ ok: z.literal(true), id: z.string(), url: z.string(), expiresAt: z.string() }),
    errors: ERROR_CODES,
  }),
  revokeShowcaseLink: defineOperation({
    name: 'revokeShowcaseLink',
    kind: 'command',
    input: z.object({ showcaseId: z.string().trim().min(1).max(40) }),
    result: z.object({ ok: z.literal(true) }),
    errors: ERROR_CODES,
  }),
  listOptedInCustomers: defineOperation({
    name: 'listOptedInCustomers',
    kind: 'list',
    input: z.object({
      ...pageInput,
      /** Part of the name; no phone is searched or returned. */
      q: z.string().trim().max(60).optional(),
    }),
    result: pageResult(optedInCustomer),
    errors: ERROR_CODES,
  }),
} as const;

/**
 * The public showcase page's read (EP-34-S14b): `POST /api/showcase/read` with `{ token }`. It is
 * not an operation, because the operation router needs a session. A piece carries a name, purity,
 * style, pure gold and a signed photo address only: no id, tag, HUID, maker, supplier, date,
 * customer, staff, price or value.
 */
export const PUBLIC_SHOWCASE_NOT_FOUND = BROADCAST_MESSAGES.showcaseGone;
export const publicShowcaseResult = z.union([
  z
    .object({
      ok: z.literal(true),
      pieces: z.array(
        z
          .object({
            name: z.string(),
            purity: z.string().nullable(),
            style: z.string().nullable(),
            /** Gross minus stones, four decimals. */
            pureGoldG: z.string(),
            /** A signed, expiring address of the display photo; null with no photo or no file storage. */
            photoUrl: z.string().nullable(),
          })
          .strict(),
      ),
    })
    .strict(),
  z.object({ ok: z.literal(false), code: z.literal('not_found'), message: z.literal(PUBLIC_SHOWCASE_NOT_FOUND) }).strict(),
]);
export type PublicShowcaseResult = z.infer<typeof publicShowcaseResult>;
