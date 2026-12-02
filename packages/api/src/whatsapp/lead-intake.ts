/**
 * The lead intake interface (EP-12-S7). EP-29 creates the lead from a handoff and returns its code
 * (LD-…); until EP-29 exists, `recordingLeadIntake` keeps the most recent handoffs in memory,
 * logs one line without the phone or text, and returns null, so the InboundMessage's
 * handed_to_lead_code stays empty (FU-EP12-03). The InboundMessage row is the record of receipt.
 */
import type { ShopContext } from '../db/shop-context.js';
import type { Tx } from '../pipeline/operation-transaction.js';
export interface LeadHandoff {
  /** The provider message id (wamid) of the InboundMessage. */
  inboundMessageId: string;
  senderPhone: string;
  text: string | null;
  /** StoredFile codes of the media kept (EP-09), for EP-29 to attach to the lead. */
  mediaFileIds: string[];
  /** One inboundNotKeptNote per attachment that was not kept (EP-12-S8 AC3). */
  notKeptNotes: string[];
  /** The OutboundMessage code replied to (e.g. a VIP Bridal broadcast), when Meta supplies it. */
  repliedToOutboundCode: string | null;
}
export interface LeadIntake {
  /** Runs in the job's transaction; returns the new lead, or null when no lead was made. */
  handOff(tx: Tx, shop: ShopContext, handoff: LeadHandoff): Promise<{ leadCode: string } | null>;
}
const KEEP = 100;
export function recordingLeadIntake(log: (line: string) => void = console.log): LeadIntake & { handoffs: LeadHandoff[] } {
  const handoffs: LeadHandoff[] = [];
  return {
    handoffs,
    async handOff(_tx, _shop, handoff) {
      handoffs.push(handoff);
      if (handoffs.length > KEEP) handoffs.shift();
      log(`[whatsapp] message ${handoff.inboundMessageId} recorded for lead intake (no lead until EP-29)`);
      return null;
    },
  };
}
