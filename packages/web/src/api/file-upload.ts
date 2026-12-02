/**
 * The upload client for `POST /api/files` (EP-09-S2, S3; EP-20-S10a): the file is the raw body,
 * what it is and where it goes are in the query (`uploadQuery`), and the answer is the new file's
 * id. The browser sets Content-Length from the Blob. An upload whose answer did not come back
 * (network failure, time-out) keeps its Idempotency-Key, so sending the same file again cannot
 * store it twice; any definite answer, or another file, starts a new key.
 */
import type { ErrorCode, FileOwnerType, FileRole, UPLOAD_PURPOSES } from '@goldsmith/shared';
import { type FetchFn, type HttpAnswer, type HttpFailure, NETWORK_MESSAGE } from './http';
/** A photo over a slow phone connection takes longer than an operation call. */
export const UPLOAD_TIMEOUT_MS = 60_000;
type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];
const UNREADABLE_MESSAGE = 'The server gave an answer that could not be read. Try again.';
export interface UploadRequest {
  name: string;
  purpose: UploadPurpose;
  /** Attach the file in the same transaction, e.g. a karigar's bench photo on an own job. */
  target?: { ownerType: FileOwnerType; ownerId: string; role: FileRole };
}
export type UploadAnswer = HttpAnswer<{ ok: true; id: string }>;
export interface UploaderOptions {
  fetchFn?: FetchFn;
  newKey?: () => string;
  timeoutMs?: number;
}
const networkFailure = (message = NETWORK_MESSAGE): HttpFailure => ({ ok: false, code: 'internal', message, network: true });
/** `/api/files?name=…&purpose=…[&ownerType&ownerId&role]`. */
export function uploadUrl(request: UploadRequest): string {
  const query = new URLSearchParams({ name: request.name, purpose: request.purpose });
  if (request.target) {
    query.set('ownerType', request.target.ownerType);
    query.set('ownerId', request.target.ownerId);
    query.set('role', request.target.role);
  }
  return `/api/files?${query.toString()}`;
}
async function postFile(url: string, file: Blob, key: string, fetchFn: FetchFn, timeoutMs: number): Promise<UploadAnswer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetchFn(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': file.type || 'application/octet-stream', 'Idempotency-Key': key },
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
      return networkFailure(UNREADABLE_MESSAGE);
    }
    if (res.ok) return { ok: true, data: json as { ok: true; id: string } };
    const err = (json ?? {}) as { code?: ErrorCode; message?: string; field?: string };
    return {
      ok: false,
      code: err.code ?? 'internal',
      message: err.message ?? NETWORK_MESSAGE,
      ...(err.field ? { field: err.field } : {}),
    };
  } finally {
    clearTimeout(timer);
  }
}
export interface Uploader {
  upload(file: Blob, request: UploadRequest): Promise<UploadAnswer>;
}
export function createUploader(options: UploaderOptions = {}): Uploader {
  const newKey = options.newKey ?? (() => globalThis.crypto.randomUUID());
  const fetchFn: FetchFn = options.fetchFn ?? ((u, init) => globalThis.fetch(u, init));
  const timeoutMs = options.timeoutMs ?? UPLOAD_TIMEOUT_MS;
  let pending: { file: Blob; key: string } | null = null;
  return {
    async upload(file, request) {
      if (pending?.file !== file) pending = { file, key: newKey() };
      const answer = await postFile(uploadUrl(request), file, pending.key, fetchFn, timeoutMs);
      if (answer.ok || !answer.network) pending = null;
      return answer;
    },
  };
}
