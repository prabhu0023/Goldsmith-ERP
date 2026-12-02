/**
 * The one internal WhatsApp provider interface (EP-12-S1). Every provider call goes through it,
 * so the provider chosen under D8 (Meta WhatsApp Cloud API) can be replaced. Implementations:
 * metaCloudProvider (real), StubWhatsAppProvider (development) and the test-only
 * FakeWhatsAppProvider (test/whatsapp/fake-provider.ts).
 */
import type { metaTemplateCategory } from '@goldsmith/shared';
export type MetaTemplateCategory = ReturnType<typeof metaTemplateCategory>;
export interface SendTemplateRequest {
  /** The sender's provider account reference (Meta phone number id). */
  from: string;
  /** The recipient's phone, +<country><number>. */
  to: string;
  templateName: string;
  language: string;
  /** Plain values for {{1}}…{{n}}, secrets included; only ever held in memory. */
  params: readonly string[];
}
export interface SendTextRequest {
  from: string;
  to: string;
  text: string;
}
export interface RegisterTemplateRequest {
  name: string;
  category: MetaTemplateCategory;
  language: string;
  body: string;
  /** One example value per variable, for Meta's review. */
  examples?: readonly string[];
}
export interface WhatsAppProvider {
  sendTemplate(request: SendTemplateRequest): Promise<{ providerMessageId: string }>;
  sendText(request: SendTextRequest): Promise<{ providerMessageId: string }>;
  registerTemplate(request: RegisterTemplateRequest): Promise<{ providerTemplateId: string; status: 'pending' | 'approved' | 'rejected' }>;
  /** Throws MediaTooLargeError, without reading the rest, once the body passes `maxBytes`. */
  downloadMedia(mediaId: string, maxBytes?: number): Promise<{ bytes: Buffer; mimeType: string }>;
  /** Whether the provider answers; never throws. */
  ping(): Promise<'up' | 'down'>;
}
export type WhatsAppProviderErrorKind = 'timeout' | 'rejected' | 'unavailable';
/** A provider call that failed. The message is already redacted: no token, phone or secret. */
export class WhatsAppProviderError extends Error {
  constructor(
    readonly kind: WhatsAppProviderErrorKind,
    message: string,
    readonly providerCode?: number,
  ) {
    super(message);
    this.name = 'WhatsAppProviderError';
  }
}
/** A media download stopped because the file is larger than the caller's limit (EP-09's). */
export class MediaTooLargeError extends WhatsAppProviderError {
  constructor(readonly maxBytes: number) {
    super('rejected', `The WhatsApp media is larger than ${maxBytes} bytes.`);
    this.name = 'MediaTooLargeError';
  }
}
