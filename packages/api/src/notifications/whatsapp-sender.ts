/**
 * The WhatsApp send interface (EP-11-S13). EP-12 builds the Meta WhatsApp Cloud API sender
 * behind it (answered D8) and its receipt handler, which calls recordDeliveryReceipt. Until then
 * the stub records each call (the phone masked in its log line) outside production, and in
 * production every send fails, so the row is retried and ends failed and reported
 * (docs/followups.md).
 */
import { maskPhone } from '../auth/mask.js';

export interface WhatsAppMessage {
  /** The recipient's phone, +91XXXXXXXXXX, read at send time and never stored. */
  to: string;
  /** The Meta template name, e.g. jgd_parcel_mismatch. */
  templateRef: string;
  variables: Record<string, string | number>;
  /** The rendered text, identical to the app notice (EP-11-S2 AC3). */
  text: string;
}

export interface WhatsAppSender {
  send(message: WhatsAppMessage): Promise<{ providerMessageId: string }>;
}

export class StubWhatsAppSender implements WhatsAppSender {
  readonly sent: WhatsAppMessage[] = [];
  constructor(private readonly log: (line: string) => void = console.log) {}
  async send(message: WhatsAppMessage) {
    this.sent.push({ ...message, variables: { ...message.variables } });
    this.log(`[whatsapp stub] ${message.templateRef} to ${maskPhone(message.to)}`);
    return { providerMessageId: `wa-stub-${this.sent.length}` };
  }
}

export const disabledWhatsAppSender: WhatsAppSender = {
  async send() {
    throw new Error('WhatsApp is not connected yet (EP-12)');
  },
};
