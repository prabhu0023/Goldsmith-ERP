/**
 * The WhatsApp send interface (EP-11-S13). With WHATSAPP_DELIVERY_MODE=whatsapp, EP-12's
 * whatsAppNotificationSender (src/whatsapp/outbound.ts) sends through the Meta WhatsApp Cloud API
 * (answered D8), and its receipts call recordDeliveryReceipt. In stub mode the stub records each
 * call (the phone masked in its log line); with WhatsApp disabled (production without the mode)
 * every send fails, so the row is retried and ends failed and reported.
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
  /** Meta's positional values {{1}}…{{n}}: each variable in order of first use in the notice (EP-12). */
  params?: string[];
  /** What the EP-12 sender needs to send and record the notice. */
  context?: {
    shopId: string;
    recipientUserId: string;
    /** The notification's code, e.g. NT-2026-00042. */
    notificationCode: string;
    /** notify:<code>, so a retry sends once (EP-12-S3 AC5). */
    idempotencyKey: string;
    /** The last delivery attempt: a failure is then reported (EP-12-S12 AC3). */
    finalAttempt: boolean;
  };
}

export interface WhatsAppSender {
  send(message: WhatsAppMessage): Promise<{ providerMessageId: string }>;
}

export class StubWhatsAppSender implements WhatsAppSender {
  readonly sent: WhatsAppMessage[] = [];
  constructor(private readonly log: (line: string) => void = console.log) {}
  async send(message: WhatsAppMessage) {
    // The four EP-11 fields only: params and context are for the EP-12 sender.
    this.sent.push({ to: message.to, templateRef: message.templateRef, variables: { ...message.variables }, text: message.text });
    this.log(`[whatsapp stub] ${message.templateRef} to ${maskPhone(message.to)}`);
    return { providerMessageId: `wa-stub-${this.sent.length}` };
  }
}

export const disabledWhatsAppSender: WhatsAppSender = {
  async send() {
    throw new Error('WhatsApp is not connected (WHATSAPP_DELIVERY_MODE is not set)');
  },
};
