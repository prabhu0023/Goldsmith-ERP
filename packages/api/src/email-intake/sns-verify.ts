/**
 * Amazon SNS message signatures (EP-29-S2 AC3). An SNS HTTPS delivery is accepted only when:
 *   - it is a `Notification` or a `SubscriptionConfirmation` with every signed field present;
 *   - SigningCertURL is https on `sns.<region>.amazonaws.com` with a `.pem` path, so a forged body
 *     cannot point the api at a key of its own;
 *   - TopicArn equals the configured topic;
 *   - the Signature (base64) verifies over AWS's canonical string ("<key>\n<value>\n" for each
 *     signed field in order) with the certificate: SignatureVersion 1 is RSA-SHA1, 2 is RSA-SHA256.
 * The certificate fetcher is injected; `httpsCertFetcher` (production) caches each certificate by
 * URL and gives up after 10 s. Tests use a node:crypto key pair and a fake fetcher.
 */
import { createVerify } from 'node:crypto';
export interface SnsMessage {
  Type: 'Notification' | 'SubscriptionConfirmation';
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
}
/** Returns the PEM certificate (or public key) at an SNS SigningCertURL. */
export type FetchCert = (url: string) => Promise<string>;
export interface SnsVerifyOptions {
  topicArn: string;
  fetchCert: FetchCert;
}
export type SnsVerifyResult = { ok: true; message: SnsMessage } | { ok: false; reason: string };
const SIGNED_FIELDS = {
  Notification: ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type'],
  SubscriptionConfirmation: ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'],
} as const;
/** Only the optional Subject may be left out of a signed notification. */
const OPTIONAL_FIELDS: readonly string[] = ['Subject'];
const ALGORITHMS: Record<string, string> = { '1': 'RSA-SHA1', '2': 'RSA-SHA256' };
const SNS_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com$/;
export const CERT_FETCH_TIMEOUT_MS = 10_000;
/** True for an https URL on an SNS host (`sns.<region>.amazonaws.com`); `pem` also needs a .pem path. */
export function isSnsUrl(text: string, pem = false): boolean {
  if (!URL.canParse(text)) return false;
  const url = new URL(text);
  return url.protocol === 'https:' && SNS_HOST.test(url.hostname) && (!pem || url.pathname.endsWith('.pem'));
}
/** AWS's string to sign for `message`: "<key>\n<value>\n" for each signed field present, in order. */
export function snsCanonicalString(message: Record<string, unknown>): string {
  const type = message.Type as keyof typeof SIGNED_FIELDS;
  return SIGNED_FIELDS[type]
    .filter((key) => typeof message[key] === 'string')
    .map((key) => `${key}\n${message[key] as string}\n`)
    .join('');
}
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Check an SNS body; the reason names what was wrong, never a value from the body. */
export async function verifySnsMessage(body: unknown, options: SnsVerifyOptions): Promise<SnsVerifyResult> {
  if (!isRecord(body) || (body.Type !== 'Notification' && body.Type !== 'SubscriptionConfirmation')) {
    return { ok: false, reason: 'not an SNS notification' };
  }
  for (const key of SIGNED_FIELDS[body.Type]) {
    if (typeof body[key] !== 'string' && !OPTIONAL_FIELDS.includes(key)) return { ok: false, reason: 'not an SNS notification' };
  }
  if (typeof body.Signature !== 'string' || body.Signature === '') return { ok: false, reason: 'no signature' };
  const algorithm = typeof body.SignatureVersion === 'string' ? ALGORITHMS[body.SignatureVersion] : undefined;
  if (algorithm === undefined) return { ok: false, reason: 'unknown signature version' };
  if (typeof body.SigningCertURL !== 'string' || !isSnsUrl(body.SigningCertURL, true)) {
    return { ok: false, reason: 'certificate URL not allowed' };
  }
  if (body.TopicArn !== options.topicArn) return { ok: false, reason: 'wrong topic' };
  let cert: string;
  try {
    cert = await options.fetchCert(body.SigningCertURL);
  } catch {
    return { ok: false, reason: 'certificate not fetched' };
  }
  let good: boolean;
  try {
    good = createVerify(algorithm).update(snsCanonicalString(body), 'utf8').verify(cert, body.Signature, 'base64');
  } catch {
    good = false;
  }
  return good ? { ok: true, message: body as unknown as SnsMessage } : { ok: false, reason: 'wrong signature' };
}
/** GET `url` with a timeout; throws on a non-2xx answer. */
async function getText(fetchFn: typeof fetch, url: string, timeoutMs: number): Promise<string> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`SNS answered ${res.status}`);
  return res.text();
}
/** The production certificate fetcher: https GET with a 10 s timeout, cached in memory by URL. */
export function httpsCertFetcher(opts: { fetch?: typeof fetch; timeoutMs?: number } = {}): FetchCert {
  const fetchFn = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? CERT_FETCH_TIMEOUT_MS;
  const cache = new Map<string, Promise<string>>();
  return (url) => {
    let cert = cache.get(url);
    if (!cert) {
      cert = getText(fetchFn, url, timeoutMs);
      cache.set(url, cert);
      // A failed fetch is not kept, so the next delivery tries again.
      cert.catch(() => cache.delete(url));
    }
    return cert;
  };
}
/** The production subscription confirmation: GET the SubscribeURL SNS sent (already host-checked). */
export function httpsConfirmSubscription(opts: { fetch?: typeof fetch; timeoutMs?: number } = {}): (url: string) => Promise<void> {
  const fetchFn = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? CERT_FETCH_TIMEOUT_MS;
  return async (url) => {
    await getText(fetchFn, url, timeoutMs);
  };
}
