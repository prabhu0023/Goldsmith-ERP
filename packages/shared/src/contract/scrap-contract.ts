/**
 * Scrap requests (EP-27). `requestScrap` asks the owner to melt an in-stock piece: it takes the
 * tag number and the reason as typed. The reason is not checked here: the handler answers a
 * missing or short one with the prototype sentence ("Say why it should be scrapped.") as
 * `rule_refused`, after the piece check (order as the prototype). `readScrapRequest` is one
 * request, for the owner or the person who asked. `listPendingScrapRequests` is the owner's queue,
 * oldest first. Weights are four-decimal gram strings from integer units; no money fields.
 */
import { z } from 'zod';
import { createdResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
/** A person by user id and name; the id is empty for a prototype row that held only a name. */
const person = z.object({ id: z.string().nullable(), name: z.string() });
export const scrapRequestItem = z.object({
  requestId: z.string(),
  status: z.enum(['pending', 'scrapped', 'declined']),
  tagNo: z.string(),
  pieceName: z.string(),
  purity: z.string().nullable(),
  /** Asia/Kolkata days from entering stock to today; null when the piece never was in stock. */
  daysInStock: z.number().int().nullable(),
  grossG: z.string(),
  stoneG: z.string(),
  pureGoldG: z.string(),
  requestedBy: person.nullable(),
  requestedAt: z.iso.datetime().nullable(),
  reason: z.string(),
  decidedBy: person.nullable(),
  decidedAt: z.iso.datetime().nullable(),
  /** The pool entry (PL-nnn) a scrapped request put the gold back with; null otherwise. */
  poolEntryCode: z.string().nullable(),
});
export const scrapOperations = {
  requestScrap: defineOperation({
    name: 'requestScrap',
    kind: 'create',
    input: z.object({ tagNo: z.string(), reason: z.string() }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  readScrapRequest: defineOperation({
    name: 'readScrapRequest',
    kind: 'read',
    input: z.object({ requestId: z.string().trim().min(1) }),
    result: z.object({ ok: z.literal(true), request: scrapRequestItem }),
    errors: ERROR_CODES,
  }),
  listPendingScrapRequests: defineOperation({
    name: 'listPendingScrapRequests',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(scrapRequestItem),
    errors: ERROR_CODES,
  }),
} as const;
