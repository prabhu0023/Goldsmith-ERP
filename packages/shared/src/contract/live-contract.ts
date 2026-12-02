/**
 * The live channel's operations (EP-07-S4, S8). D3 is decided: Server-Sent Events, so the stream
 * is one-way and the browser asks for everything else through `POST /api/ops/:operation` like any
 * other call (session, permission list, one transaction). `connectionId` is the stream's id from
 * its `hello` message; a stream of another user, or one that is not open on this server, answers
 * not_found.
 *
 * Presence (S8): a client calls joinParcelPresence when a parcel screen opens and again every few
 * seconds as its heartbeat; an entry whose heartbeats stop expires on the server. leaveParcelPresence
 * on leaving the screen. Joining also subscribes the stream to `parcel:<code>`, where the presence
 * lists travel. A join naming `pieceId` (the item open on the tag form, EP-21-S12) shows it to the
 * others; joining again with another item moves the entry.
 *
 * The browser makes these calls on its own (heartbeats, badge reads after an event, re-subscribing
 * after a reconnect), so none of them extends the session's idle expiry (`extendsSession: false`,
 * EP-04-S12); the session is still checked on each.
 */
import { z } from 'zod';
import { okResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

const connectionId = z.uuid();
const channel = z.string().trim().min(1).max(200);
const parcelId = z.string().trim().min(1).max(100);
const badgeCount = z.number().int().min(0).optional();

export const liveOperations = {
  subscribeLiveChannel: defineOperation({
    name: 'subscribeLiveChannel',
    kind: 'command',
    input: z.object({ connectionId, channel }),
    result: okResult,
    errors: ERROR_CODES,
    extendsSession: false,
  }),
  unsubscribeLiveChannel: defineOperation({
    name: 'unsubscribeLiveChannel',
    kind: 'command',
    input: z.object({ connectionId, channel }),
    result: okResult,
    errors: ERROR_CODES,
    extendsSession: false,
  }),
  joinParcelPresence: defineOperation({
    name: 'joinParcelPresence',
    kind: 'command',
    /** `pieceId`: the tag number of the item open on the form (EP-21-S12), when there is one. */
    input: z.object({ connectionId, parcelId, pieceId: z.string().trim().min(1).max(64).optional() }),
    result: z.object({
      ok: z.literal(true),
      /** The others who have the parcel open, never the caller; `pieceId` only when they have an item open. */
      others: z.array(z.object({ userId: z.string(), name: z.string(), pieceId: z.string().optional() })),
    }),
    errors: ERROR_CODES,
    extendsSession: false,
  }),
  leaveParcelPresence: defineOperation({
    name: 'leaveParcelPresence',
    kind: 'command',
    input: z.object({ connectionId, parcelId }),
    result: okResult,
    errors: ERROR_CODES,
    extendsSession: false,
  }),
  /**
   * The rail badge counts for the caller's role (EP-07-S9), from server data by the shared
   * railBadgeCounts rule. A live event with `refreshesBadges` only triggers this read.
   */
  readRailBadges: defineOperation({
    name: 'readRailBadges',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      badges: z.object({
        decisions: badgeCount,
        leads: badgeCount,
        parcels: badgeCount,
        stock: badgeCount,
      }),
    }),
    errors: ERROR_CODES,
    extendsSession: false,
  }),
} as const;
