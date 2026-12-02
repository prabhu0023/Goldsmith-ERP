/**
 * The lead intake interface (EP-12-S7). `whatsappLeadIntake` (EP-29) creates the lead from a
 * handoff through the channel-neutral `intakeInboundMessage` and returns its code (LD-…), or the
 * code of the lead a copy repeats; the api wires it in src/index.ts (FU-EP12-03).
 * `recordingLeadIntake` keeps the most recent handoffs in memory, logs one line without the phone
 * or text, and returns null; it stays for tests. The InboundMessage row is the record of receipt.
 */
import { intakePhoneLabel } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { intakeInboundMessage } from '../leads/intake.js';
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
  /** whatsapp_inbound_messages.received_at: the lead's arrival time (EP-29-S3 AC2). */
  receivedAt: Date;
}
export interface LeadIntake {
  /** Runs in the job's transaction; returns the new lead, or null when no lead was made. */
  handOff(tx: Tx, shop: ShopContext, handoff: LeadHandoff): Promise<{ leadCode: string } | null>;
}
/** The EP-29 intake: each handoff becomes a needs_glance lead, or is linked to the lead it repeats. */
export function whatsappLeadIntake(): LeadIntake {
  return {
    async handOff(tx, shop, handoff) {
      // The webhook job stores the message at its own run time, so received_at is that time too.
      const { leadCode } = await intakeInboundMessage(tx, shop, handoff.receivedAt, {
        channel: 'whatsapp',
        providerMessageId: handoff.inboundMessageId,
        emailMessageId: null,
        threadId: intakePhoneLabel(handoff.senderPhone),
        senderPhone: handoff.senderPhone,
        senderAddress: null,
        senderName: null,
        subject: null,
        receivedAt: handoff.receivedAt,
        text: handoff.text,
        fileCodes: handoff.mediaFileIds,
        notKeptNotes: handoff.notKeptNotes,
        repliedToOutboundCode: handoff.repliedToOutboundCode,
      });
      return { leadCode };
    },
  };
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
