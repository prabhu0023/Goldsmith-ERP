/**
 * The owner's Decisions home (EP-32): five reads, all owner only. `readOwnerQueue` is the one
 * call that builds the cards (S1); the others fill the blocks under them: what went through
 * without the owner today (S7), where the gold is (S9), the karigars worst first (S10) and the
 * ageing alert (S11). Weights are four-decimal gram strings from integer sums; no read has an
 * amount or value, and the karigar list has no rating (the formula is open, G4).
 */
import { z } from 'zod';
import { OWNER_ACTION_ROUTES, OWNER_QUEUE_BLOCKS, OWNER_QUEUE_KINDS } from '../domain/decisions-home.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

/** What a card's button opens: a route id and its parameters (all text). */
const cardAction = z.object({
  label: z.string(),
  route: z.enum(OWNER_ACTION_ROUTES),
  params: z.record(z.string(), z.string()),
});

/** One card of the queue (S1 AC2). `note` is a second line; `problemId` is set on `problem` cards only (S4 AC3). */
export const ownerQueueCard = z.object({
  key: z.string(),
  kind: z.enum(OWNER_QUEUE_KINDS),
  block: z.enum(OWNER_QUEUE_BLOCKS),
  title: z.string(),
  detail: z.string(),
  note: z.string().nullable(),
  action: cardAction,
  problemId: z.string().nullable(),
});

const gramsText = z.string();

/** A button of the ageing card: it opens `route`, which may not be wired yet (S11 AC2, AC3). */
const ageingAction = z.object({
  kind: z.enum(['push', 'melt']),
  label: z.string(),
  route: z.string(),
  params: z.record(z.string(), z.string()),
});

export const decisionsOperations = {
  /** The cards waiting on the owner, in order, with the counts the badge shows (S1). */
  readOwnerQueue: defineOperation({
    name: 'readOwnerQueue',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      cards: z.array(ownerQueueCard),
      blockingCount: z.number().int(),
      lateCount: z.number().int(),
      total: z.number().int(),
    }),
    errors: ERROR_CODES,
  }),
  /** Parcels released today with no loss, pieces and wishes out today (S7). `date` is the shop's day. */
  readWentThroughToday: defineOperation({
    name: 'readWentThroughToday',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      date: z.string(),
      parcels: z.object({
        count: z.number().int(),
        pieceCount: z.number().int(),
        pureGoldG: gramsText,
        codes: z.array(z.string()),
      }),
      piecesOut: z.number().int(),
      piecesOutGoldG: gramsText,
      wishesSent: z.number().int(),
    }),
    errors: ERROR_CODES,
  }),
  /** Where the gold is right now (S9). */
  readGoldLocations: defineOperation({
    name: 'readGoldLocations',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      floor: z.object({ pieceCount: z.number().int(), pureGoldG: gramsText }),
      withKarigars: z.object({ goldG: gramsText, openJobs: z.number().int(), pastDateJobs: z.number().int() }),
      pool: z.object({ balanceG: gramsText }),
      outToday: z.object({ pieceCount: z.number().int(), pureGoldG: gramsText }),
    }),
    errors: ERROR_CODES,
  }),
  /**
   * The karigars over their wastage allowance, worst first, and those inside it (S10). `total` is
   * every karigar; `unmeasured` those with no finished job (in neither list). No rating (G4).
   */
  listKarigarsWorstFirst: defineOperation({
    name: 'listKarigarsWorstFirst',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      total: z.number().int(),
      unmeasured: z.number().int(),
      over: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          specialties: z.array(z.string()),
          openJobs: z.number().int(),
          metalLossBp: z.number().int(),
          wastageBp: z.number().int(),
          daysLate: z.number().int(),
        }),
      ),
      inside: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
    errors: ERROR_CODES,
  }),
  /** The gold sitting too long, or null when no threshold is set or nothing is older (S11). */
  readAgeingAlert: defineOperation({
    name: 'readAgeingAlert',
    kind: 'read',
    input: z.object({}),
    result: z.object({
      ok: z.literal(true),
      alert: z
        .object({
          thresholdDays: z.number().int(),
          pieceCount: z.number().int(),
          pureGoldG: gramsText,
          mostlyStyle: z.string().nullable(),
          oldestDays: z.number().int(),
          pieceIds: z.array(z.string()),
          title: z.string(),
          detail: z.string(),
          actions: z.array(ageingAction),
        })
        .nullable(),
    }),
    errors: ERROR_CODES,
  }),
} as const;
