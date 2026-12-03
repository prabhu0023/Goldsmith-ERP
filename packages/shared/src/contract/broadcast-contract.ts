/**
 * Broadcasts (EP-34). Staff and owner count an audience, pick one of the fixed approved message
 * texts (Option A: the text is not edited and {name} is the only variable), attach in-stock
 * pieces, keep a draft and preview it as one real recipient reads it. The audience is resolved on
 * the server by one function, so the count on screen and a send use the same rule. A count
 * returns numbers only, never a name or a phone. No price, rupee or value field (BR-34-4).
 */
import { z } from 'zod';
import { AUDIENCES, BROADCAST_STATUSES } from '../domain/broadcast-rules.js';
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
      /** Part of the name, collection or tag. */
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
      audience,
      template: templateView.nullable(),
      /** The stored message with {name}; empty until a template is picked. */
      text: z.string(),
      pieces: z.array(draftPiece),
      /** The pure gold of the attached pieces, four decimals. */
      totalPureGoldG: z.string(),
    }),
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
} as const;
