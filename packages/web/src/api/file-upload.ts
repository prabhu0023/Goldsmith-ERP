/**
 * Upload one file to EP-09 Create File: `POST /api/files?name=…&purpose=…` with the raw bytes as
 * the body (not JSON) and an `Idempotency-Key`, so a resend cannot store it twice. The answer is
 * the new file id, or the server's refusal sentence (too large, not an allowed type) as it came.
 */
import type { ErrorCode } from '@goldsmith/shared';
import type { FetchFn, HttpAnswer, HttpFailure } from './http';
import { NETWORK_MESSAGE } from './http';
export interface UploadOptions {
  purpose?: 'image' | 'po';
  /** Looked up at call time when absent, so a test may stub `fetch` after import. */
  fetchFn?: FetchFn;
  newKey?: () => string;
}
const networkFailure = (): HttpFailure => ({ ok: false, code: 'internal', message: NETWORK_MESSAGE, network: true });
export async function uploadFile(file: Blob & { name: string }, opts: UploadOptions = {}): Promise<HttpAnswer<{ ok: true; id: string }>> {
  const fetchFn: FetchFn = opts.fetchFn ?? ((u, init) => globalThis.fetch(u, init));
  const newKey = opts.newKey ?? (() => globalThis.crypto.randomUUID());
  const query = new URLSearchParams({ name: file.name || 'photo', purpose: opts.purpose ?? 'image' });
  let res: Response;
  try {
    res = await fetchFn(`/api/files?${query.toString()}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/octet-stream', 'Idempotency-Key': newKey() },
      body: file,
    });
  } catch {
    return networkFailure();
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return networkFailure();
  }
  if (res.ok) return { ok: true, data: json as { ok: true; id: string } };
  const err = (json ?? {}) as { code?: ErrorCode; message?: string; field?: string };
  return { ok: false, code: err.code ?? 'internal', message: err.message ?? NETWORK_MESSAGE, ...(err.field ? { field: err.field } : {}) };
}
