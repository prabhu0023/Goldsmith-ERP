/**
 * The Meta WhatsApp Cloud API client (EP-12-S1, answered D8), behind WhatsAppProvider. The base
 * URL comes from WHATSAPP_API_BASE_URL (Meta's Graph API by default), so its own test points it
 * at a local server; no test ever calls Meta.
 *
 * Errors: no answer within the timeout is `timeout`; an HTTP 4xx is `rejected` with Meta's
 * error code; a 5xx or a network failure is `unavailable`. Every error message and log line goes
 * through redactWhatsAppText with the request's values and the access token as secrets, and a log
 * line names only the template and the masked phone (EP-12-S11): never the token, body or values.
 */
import { maskPhone } from '../auth/mask.js';
import {
  MediaTooLargeError,
  type RegisterTemplateRequest,
  type SendTemplateRequest,
  type SendTextRequest,
  type WhatsAppProvider,
  WhatsAppProviderError,
} from './provider.js';
import { redactWhatsAppText } from './whatsapp-redact.js';
export interface MetaCloudProviderOptions {
  accessToken: string;
  businessAccountId: string;
  /** e.g. https://graph.facebook.com/v21.0, no trailing slash. */
  apiBaseUrl: string;
  timeoutMs?: number;
  log?: (line: string) => void;
}
export const DEFAULT_META_TIMEOUT_MS = 10000;
interface MetaError {
  error?: { message?: unknown; code?: unknown; error_data?: { details?: unknown } };
}
/** The body, read only up to `maxBytes`: a larger declared or streamed body is cancelled. */
async function cappedBody(res: Response, maxBytes: number | undefined): Promise<Buffer> {
  if (maxBytes === undefined) return Buffer.from(await res.arrayBuffer());
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new MediaTooLargeError(maxBytes);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new MediaTooLargeError(maxBytes);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
const digitsOnly = (phone: string): string => phone.replace(/[^0-9]/g, '');
const TEMPLATE_STATUS: Record<string, 'pending' | 'approved' | 'rejected'> = { APPROVED: 'approved', REJECTED: 'rejected' };
export function metaCloudProvider(options: MetaCloudProviderOptions): WhatsAppProvider {
  const { accessToken, businessAccountId, apiBaseUrl } = options;
  const timeoutMs = options.timeoutMs ?? DEFAULT_META_TIMEOUT_MS;
  const log = options.log ?? console.log;
  /** One call; a JSON body is returned, a failure thrown as WhatsAppProviderError. */
  async function call(url: string, init: { method: 'GET' | 'POST'; body?: unknown }, secrets: readonly string[]): Promise<Response> {
    const hidden = [accessToken, ...secrets];
    let res: Response;
    try {
      res = await fetch(url, {
        method: init.method,
        headers: {
          authorization: `Bearer ${accessToken}`,
          ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const name = (err as { name?: unknown }).name;
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new WhatsAppProviderError('timeout', 'The WhatsApp provider did not answer in time.');
      }
      throw new WhatsAppProviderError('unavailable', `The WhatsApp provider could not be reached: ${redactWhatsAppText(err, hidden)}`);
    }
    if (res.ok) return res;
    let detail = '';
    let code: number | undefined;
    try {
      const body = (await res.json()) as MetaError;
      const message = typeof body.error?.message === 'string' ? body.error.message : '';
      const details = typeof body.error?.error_data?.details === 'string' ? body.error.error_data.details : '';
      detail = [message, details].filter((s) => s !== '').join(' ');
      code = typeof body.error?.code === 'number' ? body.error.code : undefined;
    } catch {
      // Not JSON: the status is enough.
    }
    const said = detail === '' ? '' : `: ${redactWhatsAppText(detail, hidden)}`;
    if (res.status >= 500) throw new WhatsAppProviderError('unavailable', `The WhatsApp provider answered ${res.status}${said}`, code);
    throw new WhatsAppProviderError('rejected', `The WhatsApp provider refused the request (${res.status})${said}`, code);
  }
  async function json<T>(res: Response): Promise<T> {
    try {
      return (await res.json()) as T;
    } catch {
      throw new WhatsAppProviderError('unavailable', 'The WhatsApp provider sent an answer that is not JSON.');
    }
  }
  async function send(label: string, from: string, to: string, message: Record<string, unknown>, secrets: readonly string[]) {
    try {
      const res = await call(
        `${apiBaseUrl}/${encodeURIComponent(from)}/messages`,
        { method: 'POST', body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: digitsOnly(to), ...message } },
        secrets,
      );
      const body = await json<{ messages?: Array<{ id?: unknown }> }>(res);
      const id = body.messages?.[0]?.id;
      if (typeof id !== 'string' || id === '') throw new WhatsAppProviderError('unavailable', 'The WhatsApp provider sent no message id.');
      log(`[whatsapp] ${label} to ${maskPhone(to)}`);
      return { providerMessageId: id };
    } catch (err) {
      const kind = err instanceof WhatsAppProviderError ? err.kind : 'unavailable';
      log(`[whatsapp] ${label} to ${maskPhone(to)} failed (${kind})`);
      throw err;
    }
  }
  return {
    sendTemplate({ from, to, templateName, language, params }: SendTemplateRequest) {
      const components = params.length === 0 ? [] : [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }];
      return send(templateName, from, to, { type: 'template', template: { name: templateName, language: { code: language }, components } }, params);
    },
    sendText({ from, to, text }: SendTextRequest) {
      return send('session message', from, to, { type: 'text', text: { preview_url: false, body: text } }, [text]);
    },
    async registerTemplate({ name, category, language, body, examples }: RegisterTemplateRequest) {
      const component: Record<string, unknown> = { type: 'BODY', text: body };
      if (examples && examples.length > 0) component.example = { body_text: [examples] };
      const res = await call(
        `${apiBaseUrl}/${encodeURIComponent(businessAccountId)}/message_templates`,
        { method: 'POST', body: { name, category, language, components: [component] } },
        examples ?? [],
      );
      const answer = await json<{ id?: unknown; status?: unknown }>(res);
      if (typeof answer.id !== 'string' || answer.id === '') {
        throw new WhatsAppProviderError('unavailable', 'The WhatsApp provider sent no template id.');
      }
      log(`[whatsapp] template ${name} submitted`);
      return { providerTemplateId: answer.id, status: TEMPLATE_STATUS[String(answer.status)] ?? 'pending' };
    },
    async downloadMedia(mediaId: string, maxBytes?: number) {
      const meta = await json<{ url?: unknown; mime_type?: unknown }>(
        await call(`${apiBaseUrl}/${encodeURIComponent(mediaId)}`, { method: 'GET' }, []),
      );
      if (typeof meta.url !== 'string' || !URL.canParse(meta.url)) {
        throw new WhatsAppProviderError('unavailable', 'The WhatsApp provider sent no media link.');
      }
      const res = await call(meta.url, { method: 'GET' }, []);
      const bytes = await cappedBody(res, maxBytes);
      const mimeType = typeof meta.mime_type === 'string' ? meta.mime_type : (res.headers.get('content-type') ?? 'application/octet-stream');
      return { bytes, mimeType };
    },
    async ping() {
      try {
        await call(`${apiBaseUrl}/${encodeURIComponent(businessAccountId)}?fields=id`, { method: 'GET' }, []);
        return 'up';
      } catch {
        return 'down';
      }
    },
  };
}
