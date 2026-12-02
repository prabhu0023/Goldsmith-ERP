/**
 * The test WhatsApp provider (EP-12): records every call, shows what the recipient's WhatsApp
 * would show (the registered body with {{n}} filled), and plays scripted failures and media.
 * Never touches the network.
 */
import {
  MediaTooLargeError,
  type RegisterTemplateRequest,
  type SendTemplateRequest,
  type SendTextRequest,
  type WhatsAppProvider,
  WhatsAppProviderError,
} from '../../src/whatsapp/provider.js';
export type FakeFailure =
  | { kind: 'timeout' }
  | { kind: 'rejected'; code?: number; message?: string }
  | { kind: 'unavailable'; message?: string };
export interface FakeDelivery {
  to: string;
  from: string;
  /** Null for a session message. */
  templateName: string | null;
  /** What the phone shows. */
  text: string;
  providerMessageId: string;
}
export class FakeWhatsAppProvider implements WhatsAppProvider {
  /** Every send attempt, failed ones included. */
  readonly calls: Array<({ kind: 'template' } & SendTemplateRequest) | ({ kind: 'text' } & SendTextRequest)> = [];
  /** The sends that reached the phone. */
  readonly delivered: FakeDelivery[] = [];
  readonly registered: RegisterTemplateRequest[] = [];
  /** Template bodies by name, filled by registerTemplate or set by a test. */
  readonly bodies = new Map<string, string>();
  readonly media = new Map<string, { bytes: Buffer; mimeType: string }>();
  ping: () => Promise<'up' | 'down'> = async () => 'up';
  private readonly failures: FakeFailure[] = [];
  private gate: Promise<void> | undefined;
  private seq = 0;
  /** The next send attempts fail in this order. */
  failNext(...failures: FakeFailure[]): this {
    this.failures.push(...failures);
    return this;
  }
  /** The next send waits for `gate` before answering. */
  holdNext(gate: Promise<void>): this {
    this.gate = gate;
    return this;
  }
  private async attempt(): Promise<void> {
    const gate = this.gate;
    this.gate = undefined;
    if (gate) await gate;
    const failure = this.failures.shift();
    if (!failure) return;
    if (failure.kind === 'timeout') throw new WhatsAppProviderError('timeout', 'The WhatsApp provider did not answer in time.');
    if (failure.kind === 'rejected') {
      throw new WhatsAppProviderError('rejected', failure.message ?? 'The WhatsApp provider refused the request (400)', failure.code);
    }
    throw new WhatsAppProviderError('unavailable', failure.message ?? 'The WhatsApp provider answered 503');
  }
  async sendTemplate(request: SendTemplateRequest) {
    this.calls.push({ kind: 'template', ...request, params: [...request.params] });
    await this.attempt();
    const body = this.bodies.get(request.templateName) ?? `[${request.templateName}]`;
    const text = body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, n: string) => request.params[Number(n) - 1] ?? '');
    const providerMessageId = `wamid.fake.${++this.seq}`;
    this.delivered.push({ to: request.to, from: request.from, templateName: request.templateName, text, providerMessageId });
    return { providerMessageId };
  }
  async sendText(request: SendTextRequest) {
    this.calls.push({ kind: 'text', ...request });
    await this.attempt();
    const providerMessageId = `wamid.fake.${++this.seq}`;
    this.delivered.push({ to: request.to, from: request.from, templateName: null, text: request.text, providerMessageId });
    return { providerMessageId };
  }
  async registerTemplate(request: RegisterTemplateRequest) {
    this.registered.push(request);
    this.bodies.set(request.name, request.body);
    return { providerTemplateId: `fake-tpl-${this.registered.length}`, status: 'pending' as const };
  }
  /** Media ids whose download was stopped at the size limit. */
  readonly stoppedAtLimit: string[] = [];
  async downloadMedia(mediaId: string, maxBytes?: number) {
    const found = this.media.get(mediaId);
    if (!found) throw new WhatsAppProviderError('rejected', 'The WhatsApp provider has no such media (404)', 100);
    if (maxBytes !== undefined && found.bytes.length > maxBytes) {
      this.stoppedAtLimit.push(mediaId);
      throw new MediaTooLargeError(maxBytes);
    }
    return found;
  }
}
