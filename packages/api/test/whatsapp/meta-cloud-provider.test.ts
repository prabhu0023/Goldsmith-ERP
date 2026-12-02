/**
 * The Meta WhatsApp Cloud API client (EP-12-S1, S11 AC3) against a local node:http server that
 * plays Meta's Graph API: request shapes, the bearer header, errors mapped to timeout, rejected
 * and unavailable, an echoed body redacted, and log lines that hold no token, phone or value.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { metaCloudProvider } from '../../src/whatsapp/meta-cloud-provider.js';
import { MediaTooLargeError, WhatsAppProviderError } from '../../src/whatsapp/provider.js';
const TOKEN = 'fake-meta-token-qx7731';
interface Seen {
  method: string;
  url: string;
  authorization: string | undefined;
  body: unknown;
}
type Reply = (req: IncomingMessage, res: ServerResponse, body: unknown) => void;
describe('metaCloudProvider (EP-12-S1)', () => {
  let server: Server;
  let base: string;
  const seen: Seen[] = [];
  let reply: Reply = (_req, res) => res.end('{}');
  const logs: string[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c: Buffer) => {
        raw += c.toString('utf8');
      });
      req.on('end', () => {
        const body = raw === '' ? undefined : (JSON.parse(raw) as unknown);
        seen.push({ method: req.method ?? '', url: req.url ?? '', authorization: req.headers.authorization, body });
        res.setHeader('content-type', 'application/json');
        reply(req, res, body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v21.0`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  afterEach(() => {
    seen.length = 0;
    logs.length = 0;
    reply = (_req, res) => res.end('{}');
  });
  const provider = (timeoutMs = 2000) =>
    metaCloudProvider({ accessToken: TOKEN, businessAccountId: 'waba-1', apiBaseUrl: base, timeoutMs, log: (l) => logs.push(l) });
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.statusCode = status;
    res.end(JSON.stringify(body));
  };
  it('sends a template to /<phone number id>/messages with the bearer token and positional values', async () => {
    reply = (_req, res) => json(res, 200, { messaging_product: 'whatsapp', messages: [{ id: 'wamid.HBgM1' }] });
    const sent = await provider().sendTemplate({
      from: 'pn-1001',
      to: '+919841033333',
      templateName: 'edit_token',
      language: 'en',
      params: ['TAG-8841', '480913'],
    });
    expect(sent).toEqual({ providerMessageId: 'wamid.HBgM1' });
    expect(seen).toEqual([
      {
        method: 'POST',
        url: '/v21.0/pn-1001/messages',
        authorization: `Bearer ${TOKEN}`,
        body: {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: '919841033333',
          type: 'template',
          template: {
            name: 'edit_token',
            language: { code: 'en' },
            components: [{ type: 'body', parameters: [{ type: 'text', text: 'TAG-8841' }, { type: 'text', text: '480913' }] }],
          },
        },
      },
    ]);
    expect(logs).toEqual(['[whatsapp] edit_token to +91 ••••• 33333']);
  });
  it('sends a session message as text', async () => {
    reply = (_req, res) => json(res, 200, { messages: [{ id: 'wamid.text1' }] });
    await provider().sendText({ from: 'pn-1001', to: '+919003744120', text: 'Your ring is ready.' });
    expect(seen[0].body).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919003744120',
      type: 'text',
      text: { preview_url: false, body: 'Your ring is ready.' },
    });
    expect(logs.join('\n')).not.toContain('Your ring');
  });
  it('S2: registers a template under the business account with its category and examples', async () => {
    reply = (_req, res) => json(res, 200, { id: '1234567890', status: 'PENDING', category: 'AUTHENTICATION' });
    const answer = await provider().registerTemplate({
      name: 'edit_token',
      category: 'AUTHENTICATION',
      language: 'en',
      body: 'JGD: confirm edit to {{1}}. Token {{2}}',
      examples: ['TAG-8841', '123456'],
    });
    expect(answer).toEqual({ providerTemplateId: '1234567890', status: 'pending' });
    expect(seen[0]).toMatchObject({
      method: 'POST',
      url: '/v21.0/waba-1/message_templates',
      body: {
        name: 'edit_token',
        category: 'AUTHENTICATION',
        language: 'en',
        components: [{ type: 'BODY', text: 'JGD: confirm edit to {{1}}. Token {{2}}', example: { body_text: [['TAG-8841', '123456']] } }],
      },
    });
  });
  it('downloads media through its link with the bearer token', async () => {
    reply = (req, res) => {
      if (req.url === '/v21.0/media-77') return json(res, 200, { url: `${base}/files/media-77`, mime_type: 'image/jpeg' });
      res.setHeader('content-type', 'image/jpeg');
      res.end(Buffer.from([0xff, 0xd8, 0xff]));
    };
    const media = await provider().downloadMedia('media-77');
    expect(media).toEqual({ bytes: Buffer.from([0xff, 0xd8, 0xff]), mimeType: 'image/jpeg' });
    expect(seen.map((s) => [s.method, s.url, s.authorization])).toEqual([
      ['GET', '/v21.0/media-77', `Bearer ${TOKEN}`],
      ['GET', '/v21.0/files/media-77', `Bearer ${TOKEN}`],
    ]);
  });
  it('stops a media download at the caller\'s limit, by its declared length or while streaming', async () => {
    const big = Buffer.alloc(5000, 1);
    let declare = true;
    reply = (req, res) => {
      if (req.url === '/v21.0/media-88') return json(res, 200, { url: `${base}/files/media-88`, mime_type: 'image/jpeg' });
      res.setHeader('content-type', 'image/jpeg');
      if (declare) {
        res.setHeader('content-length', String(big.length));
        res.end(big);
      } else {
        res.write(big.subarray(0, 2500));
        res.end(big.subarray(2500));
      }
    };
    await expect(provider().downloadMedia('media-88', 4096)).rejects.toBeInstanceOf(MediaTooLargeError);
    declare = false;
    await expect(provider().downloadMedia('media-88', 4096)).rejects.toBeInstanceOf(MediaTooLargeError);
    expect((await provider().downloadMedia('media-88', 5000)).bytes).toEqual(big);
  });
  it('S1 AC4: ping is up when the business account answers and down when it does not', async () => {
    reply = (_req, res) => json(res, 200, { id: 'waba-1' });
    expect(await provider().ping()).toBe('up');
    expect(seen[0].url).toBe('/v21.0/waba-1?fields=id');
    reply = (_req, res) => json(res, 500, { error: { message: 'down' } });
    expect(await provider().ping()).toBe('down');
    const unreachable = metaCloudProvider({ accessToken: TOKEN, businessAccountId: 'waba-1', apiBaseUrl: 'http://127.0.0.1:1', log: () => {} });
    expect(await unreachable.ping()).toBe('down');
  });
  it('S12 AC1: no answer in time is a timeout', async () => {
    reply = () => {
      // Never answers.
    };
    const err = await provider(100)
      .sendTemplate({ from: 'pn-1001', to: '+919841033333', templateName: 'jgd_lead_late', language: 'en', params: [] })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WhatsAppProviderError);
    expect((err as WhatsAppProviderError).kind).toBe('timeout');
    expect(logs).toEqual(['[whatsapp] jgd_lead_late to +91 ••••• 33333 failed (timeout)']);
  });
  it('S11 AC3: a 4xx is rejected with Meta’s code, and an echoed body loses the secret, token and phone', async () => {
    reply = (_req, res) =>
      json(res, 400, {
        error: {
          message: `(#132000) Bad parameters for +919841033333: TAG-8841 480913 token=${TOKEN}`,
          code: 132000,
          error_data: { details: 'body param 480 913 is not allowed' },
        },
      });
    const err = (await provider()
      .sendTemplate({ from: 'pn-1001', to: '+919841033333', templateName: 'edit_token', language: 'en', params: ['TAG-8841', '480913'] })
      .catch((e: unknown) => e)) as WhatsAppProviderError;
    expect(err.kind).toBe('rejected');
    expect(err.providerCode).toBe(132000);
    for (const leak of ['480913', '480 913', TOKEN, '9841033333']) expect(err.message).not.toContain(leak);
    expect(err.message).toContain('[redacted]');
    for (const leak of ['480913', '480 913', TOKEN, '9841033333', 'TAG-8841']) expect(logs.join('\n')).not.toContain(leak);
  });
  it('a 5xx or an unreachable host is unavailable', async () => {
    reply = (_req, res) => json(res, 503, { error: { message: 'Service temporarily unavailable', code: 2 } });
    const err = (await provider()
      .sendText({ from: 'pn-1001', to: '+919841033333', text: 'hello' })
      .catch((e: unknown) => e)) as WhatsAppProviderError;
    expect(err.kind).toBe('unavailable');
    const down = metaCloudProvider({ accessToken: TOKEN, businessAccountId: 'waba-1', apiBaseUrl: 'http://127.0.0.1:1', log: () => {} });
    const err2 = (await down.sendText({ from: 'pn-1001', to: '+919841033333', text: 'hello' }).catch((e: unknown) => e)) as WhatsAppProviderError;
    expect(err2.kind).toBe('unavailable');
    expect(err2.message).not.toContain(TOKEN);
  });
});
