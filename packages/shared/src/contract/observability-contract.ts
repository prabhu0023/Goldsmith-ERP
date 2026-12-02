/**
 * Client telemetry (EP-37-S3, S7, S8). The browser reports an uncaught error or a sampled timing
 * on its own, so neither call extends the session (EP-04-S12); the session is still checked.
 * Who reported (role, service) and the release are set by the server, never taken from the input.
 *
 * - createClientErrorReport: an `error` or `unhandledrejection` on a screen; the api writes one
 *   redacted `error_report` log line.
 * - createClientTiming: a live event's arrival (`live_event`, with the client's clock when it got
 *   the event and when it sent the report, so the server can correct for clock skew) or a screen's
 *   load time (`screen_load`). No event content is sent: only the catalogue name and seq.
 */
import { z } from 'zod';
import { CLIENT_ROUTE_IDS } from '../domain/client-routes.js';
import { LIVE_CATALOGUE } from '../live/live-catalogue.js';
import { okResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
export const CLIENT_DEVICE_TYPES = ['mobile', 'tablet', 'desktop'] as const;
export type ClientDeviceType = (typeof CLIENT_DEVICE_TYPES)[number];
export const CLIENT_ERROR_SOURCES = ['error', 'unhandledrejection'] as const;
const routeId = z.enum(CLIENT_ROUTE_IDS);
const liveEventNames = Object.values(LIVE_CATALOGUE).map((e) => e.name) as [string, ...string[]];
const liveEventTiming = z.object({
  type: z.literal('live_event'),
  /** The envelope's catalogue name. */
  eventName: z.enum(liveEventNames),
  seq: z.number().int().min(1),
  /** The client's clock when the event arrived. */
  receivedAt: z.iso.datetime(),
  /** The client's clock when this report was sent. */
  sentAt: z.iso.datetime(),
  /** Delivered by a catch-up replay after a reconnect; stored but left out of the median. */
  catchUp: z.boolean(),
});
const screenLoadTiming = z.object({
  type: z.literal('screen_load'),
  routeId,
  loadMs: z.number().int().min(0).max(600_000),
  deviceType: z.enum(CLIENT_DEVICE_TYPES),
});
export const observabilityOperations = {
  createClientErrorReport: defineOperation({
    name: 'createClientErrorReport',
    kind: 'command',
    input: z.object({
      routeId,
      message: z.string().min(1).max(1000),
      stack: z.string().max(8000).optional(),
      source: z.enum(CLIENT_ERROR_SOURCES),
    }),
    result: okResult,
    errors: ERROR_CODES,
    extendsSession: false,
  }),
  createClientTiming: defineOperation({
    name: 'createClientTiming',
    kind: 'command',
    input: z.object({ timing: z.discriminatedUnion('type', [liveEventTiming, screenLoadTiming]) }),
    result: okResult,
    errors: ERROR_CODES,
    extendsSession: false,
  }),
} as const;
