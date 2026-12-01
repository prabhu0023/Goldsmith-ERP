/**
 * The development WhatsApp provider (EP-12-S1): records sends in memory and logs the masked
 * phone only. Template registration answers pending. Config refuses the stub in production.
 */
import { maskPhone } from '../auth/mask.js';
import {
  type RegisterTemplateRequest,
  type SendTemplateRequest,
  type SendTextRequest,
  type WhatsAppProvider,
  WhatsAppProviderError,
} from './provider.js';
export type StubSend = ({ kind: 'template' } & SendTemplateRequest) | ({ kind: 'text' } & SendTextRequest);
export class StubWhatsAppProvider implements WhatsAppProvider {
  readonly sent: StubSend[] = [];
  readonly registered: RegisterTemplateRequest[] = [];
  constructor(private readonly log: (line: string) => void = console.log) {}
  async sendTemplate(request: SendTemplateRequest) {
    this.sent.push({ kind: 'template', ...request, params: [...request.params] });
    this.log(`[whatsapp stub] ${request.templateName} to ${maskPhone(request.to)}`);
    return { providerMessageId: `wa-stub-msg-${this.sent.length}` };
  }
  async sendText(request: SendTextRequest) {
    this.sent.push({ kind: 'text', ...request });
    this.log(`[whatsapp stub] session message to ${maskPhone(request.to)}`);
    return { providerMessageId: `wa-stub-msg-${this.sent.length}` };
  }
  async registerTemplate(request: RegisterTemplateRequest) {
    this.registered.push(request);
    return { providerTemplateId: `stub-tpl-${this.registered.length}`, status: 'pending' as const };
  }
  async downloadMedia(): Promise<{ bytes: Buffer; mimeType: string }> {
    throw new WhatsAppProviderError('unavailable', 'The WhatsApp stub holds no media.');
  }
  async ping() {
    return 'up' as const;
  }
}
