/**
 * Not an order (EP-29-S10): a greeting, spam or a question with nothing to make or sell is closed
 * as lost with the fixed reason "Not an order" through the Mark lost service, so the converted
 * refusal, the no-change answer, the version check and the timer cancel are the same. The
 * message, its attachments and the inbound_messages rows stay as they were.
 */
import { type contract, LEAD_MESSAGES } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { closeLeadAsLost } from '../services/mark-lead-lost.js';
export const markLeadNotAnOrder: Handler<typeof contract.markLeadNotAnOrder> = async (tx, ctx, input) =>
  closeLeadAsLost(tx, ctx, { leadId: input.leadId, reason: LEAD_MESSAGES.notAnOrderReason, kind: 'lead_not_an_order' });
