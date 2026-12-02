/**
 * Image uploads (EP-09-S2) from the web app: `POST /api/files?name=…&purpose=image` with the raw
 * bytes as the body, on the same origin so the session cookie travels with it. The answer is the
 * new file's id, which a save then attaches (a tag's `photoFileIds`, EP-21-S7). A refusal (too
 * large, not an image) carries the server's sentence. Same time-out and lost-connection answer as
 * `http.ts`.
 */
import { type FetchFn, type HttpFailure, NETWORK_MESSAGE, REQUEST_TIMEOUT_MS } from './http';
import type { ErrorCode } from '@goldsmith/shared';
export const UPLOAD_PATH = '/api/files';
export type UploadAnswer = { ok: true; id: string } | HttpFailure;
export interface UploadOptions {
  timeoutMs?: number;
  /** Looked up at call time when absent, so a test may stub `fetch` after import. */
  fetchFn?: FetchFn;
}
const networkFailure = (message = NETWORK_MESSAGE): HttpFailure => ({ ok: false, code: 'internal', message, network: true });
/** Uploads one image; `name` is the file name the person picked. */
export async function uploadImage(file: Blob, name: string, opts: UploadOptions = {}): Promise<UploadAnswer> {
  const { timeoutMs = REQUEST_TIMEOUT_MS } = opts;
  const fetchFn: FetchFn = opts.fetchFn ?? ((u, init) => globalThis.fetch(u, init));
  const url = `${UPLOAD_PATH}?${new URLSearchParams({ name, purpose: 'image' }).toString()}`;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<HttpFailure>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(networkFailure());
    }, timeoutMs);
  });
  const exchange = async (): Promise<UploadAnswer> => {
    let res: Response;
    try {
      res = await fetchFn(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': file.type || 'application/octet-stream' },
        body: file,
        signal: controller.signal,
      });
    } catch {
      return networkFailure();
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return networkFailure('The server gave an answer that could not be read. Try again.');
    }
    const body = (json ?? {}) as { id?: string; code?: ErrorCode; message?: string; field?: string };
    if (res.ok && typeof body.id === 'string') return { ok: true, id: body.id };
    return {
      ok: false,
      code: body.code ?? 'internal',
      message: body.message ?? NETWORK_MESSAGE,
      ...(body.field ? { field: body.field } : {}),
    };
  };
  try {
    return await Promise.race([exchange(), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}
