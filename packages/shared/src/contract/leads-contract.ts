/**
 * The lead operations (EP-28). Spread into `contract`, so they go through `POST /api/ops/:operation`
 * and the central permission check like every other operation. `leadId` is the lead code
 * ("LD-2026-214"); `customerId` the customer code; file ids the EP-09 file codes. The customer
 * name and the item names are plain strings so the handler gives the exact sentence
 * (LEAD_MESSAGES). Create Lead strips anything it does not name (`customerId`, `state`, `source`,
 * `takenBy`, `arrivedAt`): the server sets those. Times cross as UTC ISO strings; SLA labels and
 * ages come from the server clock (EP-28-S6 AC3).
 */
import { z } from 'zod';
import { LEAD_TABS } from '../domain/leads.js';
import { createdResult, pageInput, pageResult, weightG } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const leadId = z.string().trim().min(1);
const source = z.enum(['whatsapp', 'email', 'counter']);
const state = z.enum(['needs_glance', 'opened', 'being_worked', 'converted', 'lost']);
const confidence = z.enum(['clean', 'unsure', 'unreadable']);
const sla = z.object({
  phase: z.enum(['running', 'late', 'met']),
  leftH: z.number().int(),
  dueAt: z.string(),
  label: z.string(),
});
/** One inbox row. `ageLabel` is "arrived 11 h ago", or "taken 40 min ago by Rajesh" for a counter lead someone took. */
const leadRow = z.object({
  leadId: z.string(),
  title: z.string(),
  source,
  state,
  confidence,
  arrivedAt: z.string().nullable(),
  takenByName: z.string().nullable(),
  takenAt: z.string().nullable(),
  ageLabel: z.string(),
  /** Null only for a lead with no arrival time. */
  sla: sla.nullable(),
  version: z.number().int(),
});
/** One field the system read, as lead-review shows it; `check` is decided on the server (EP-29-S8). */
const leadField = z.object({
  key: z.string(),
  label: z.string(),
  /** The corrected value once someone kept the lead, else the value read. */
  value: z.string().nullable(),
  flagged: z.boolean(),
  check: z.enum(['sure', 'check this']),
});
/** One line of what the customer wants, as typed on lead-create and lead-review. */
const leadItemInput = z.object({
  name: z.string(),
  style: z.string().optional(),
  qty: z.number().int().min(1),
  /** Approximate weight of one, in grams as a decimal string; integer units after parsing. */
  approxWeightG: weightG.nullable().optional(),
});
const tabCounts = z.object({ glance: z.number().int(), worked: z.number().int(), all: z.number().int() });
export const leadOperations = {
  createLead: defineOperation({
    name: 'createLead',
    kind: 'create',
    input: z.object({
      customerName: z.string(),
      phone: z.string().optional(),
      items: z.array(leadItemInput).max(50),
      /** The shop date the customer said, YYYY-MM-DD; the handler checks it is a real date. */
      neededBy: z.string().nullable().optional(),
      note: z.string().optional(),
      /** Files the caller uploaded (EP-09) for this lead, not attached anywhere yet. */
      attachmentFileIds: z.array(z.string().trim().min(1)).max(5).optional(),
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  listLeads: defineOperation({
    name: 'listLeads',
    kind: 'list',
    input: z.object({
      tab: z.enum(LEAD_TABS),
      /** Only the leads that answer this broadcast, by its code (EP-34-S9); the tab counts stay the inbox's. */
      broadcastId: z.string().trim().min(1).max(40).optional(),
      /** Page order by arrival: `newest` or `oldest`; absent means oldest. */
      order: z.enum(['newest', 'oldest']).optional(),
      ...pageInput,
    }),
    /** Oldest first unless `order` is `newest`; `counts` are the three tabs' totals from the same read. */
    result: pageResult(leadRow).extend({ counts: tabCounts }),
    errors: ERROR_CODES,
  }),
  readLead: defineOperation({
    name: 'readLead',
    kind: 'read',
    input: z.object({ leadId }),
    result: z.object({
      ok: z.literal(true),
      lead: leadRow.extend({
        customerName: z.string().nullable(),
        phone: z.string().nullable(),
        /** The customer code the server matched by phone, or null. */
        customerId: z.string().nullable(),
        /** Shop date, YYYY-MM-DD. */
        neededBy: z.string().nullable(),
        note: z.string().nullable(),
        lostReason: z.string().nullable(),
        slaBreachedAt: z.string().nullable(),
        /** In position order; weights as four-decimal gram strings. */
        items: z.array(
          z.object({
            name: z.string().nullable(),
            style: z.string().nullable(),
            qty: z.number().int().nullable(),
            approxWeightG: z.string().nullable(),
          }),
        ),
        attachmentFileIds: z.array(z.string()),
        /** What the customer sent (EP-29-S8): the message text, or null when it had none. */
        message: z.string().nullable(),
        /** The sender: the phone for WhatsApp, the address for email; null for a counter lead. */
        senderLabel: z.string().nullable(),
        /** When the first copy of the message reached the shop (UTC ISO). */
        receivedAt: z.string().nullable(),
        /** The fields the system read, in position order. */
        fields: z.array(leadField),
        /** How many copies of the message arrived and when the last did; null for one copy (EP-29-S12 AC4). */
        copies: z.object({ count: z.number().int(), lastAt: z.string() }).nullable(),
      }),
    }),
    errors: ERROR_CODES,
  }),
  confirmLead: defineOperation({
    name: 'confirmLead',
    kind: 'command',
    /**
     * Keep a lead that needs a glance with what staff checked (EP-29-S9): the whole patch as the
     * review form holds it, at the version it read. The handler gives the sentences for an empty
     * name, no item, an unnamed line and a date that does not exist (LEAD_MESSAGES).
     */
    input: z.object({
      leadId,
      version: z.number().int().min(1),
      customerName: z.string(),
      phone: z.string().optional(),
      /** The shop date, YYYY-MM-DD, or null for none. */
      neededBy: z.string().nullable(),
      items: z.array(leadItemInput).max(50),
    }),
    result: z.object({
      ok: z.literal(true),
      lead: z.object({ leadId: z.string(), state, confidence, version: z.number().int() }),
    }),
    errors: ERROR_CODES,
  }),
  markLeadNotAnOrder: defineOperation({
    name: 'markLeadNotAnOrder',
    kind: 'command',
    /** Close a lead as lost with the reason "Not an order" (EP-29-S10); a lost lead is returned unchanged. */
    input: z.object({ leadId }),
    result: z.object({ ok: z.literal(true) }),
    errors: ERROR_CODES,
  }),
  startWorkingLead: defineOperation({
    name: 'startWorkingLead',
    kind: 'command',
    input: z.object({ leadId }),
    /** The lead as it is now: moved to being_worked, or unchanged when someone else already took it. */
    result: z.object({
      ok: z.literal(true),
      lead: z.object({
        leadId: z.string(),
        state,
        takenByName: z.string().nullable(),
        takenAt: z.string().nullable(),
        version: z.number().int(),
      }),
    }),
    errors: ERROR_CODES,
  }),
  readLateLeads: defineOperation({
    name: 'readLateLeads',
    kind: 'read',
    input: z.object({}),
    /** Running leads past their SLA, oldest first; `sentence` is null when none is late. */
    result: z.object({
      ok: z.literal(true),
      count: z.number().int(),
      sentence: z.string().nullable(),
      items: z.array(z.object({ leadId: z.string(), title: z.string(), hoursWaiting: z.number().int() })),
    }),
    errors: ERROR_CODES,
  }),
} as const;
