/**
 * The lead operations (EP-28). Staff and owner create, list, read and start working leads and read
 * the late-leads summary; a karigar is refused by the central permission check before any
 * validation. Mark lost is the EP-03 reference service in services/mark-lead-lost.ts. EP-29 adds
 * Confirm lead (keep a lead that needs a glance) and Not an order (Mark lost with a fixed reason).
 * `intakeInboundMessage` (intake.ts) is the server function the automatic intakes (EP-12 WhatsApp,
 * EP-29 email PO) call to store a message and make its lead with `insertLead` (FU-EP28-04).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { confirmLead } from './confirm-lead.js';
import { createLead } from './create-lead.js';
import { linkLeadLineToStock } from './link-line-to-stock.js';
import { listLeadLineMatches } from './list-line-matches.js';
import { listLeads } from './list-leads.js';
import { markLeadNotAnOrder } from './not-an-order.js';
import { readLateLeads } from './read-late-leads.js';
import { readLeadRouting } from './read-lead-routing.js';
import { readLead } from './read-lead.js';
import { startWorkingLead } from './start-working-lead.js';
import { unlinkLeadLine } from './unlink-lead-line.js';
export { type InboundMessageInput, type IntakeResult, intakeContentHash, intakeInboundMessage } from './intake.js';
export { insertLead, type LeadDraft, type LeadItemDraft } from './lead-store.js';
export const leadHandlers: Handlers<typeof contract> = {
  createLead,
  listLeads,
  readLead,
  startWorkingLead,
  readLateLeads,
  confirmLead,
  markLeadNotAnOrder,
  readLeadRouting,
  listLeadLineMatches,
  linkLeadLineToStock,
  unlinkLeadLine,
};
