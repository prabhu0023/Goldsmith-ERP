/**
 * The browser error reporter (EP-37-S3 client half): an uncaught `error` or an
 * `unhandledrejection` becomes one createClientErrorReport call naming the open screen. The server
 * adds who reported (web or portal, the role) and the release; the call is fire-and-forget, so a
 * failed report never raises another error. An error that repeats (same source, screen and
 * message) is sent once per minute, and at most 10 reports go per minute, so an error in a render
 * loop or a timer does not become a stream of calls.
 */
import type { ClientRouteId } from '@goldsmith/shared';
import type { ApiClient } from '../api/api-client';
const MAX_MESSAGE = 1000;
const MAX_STACK = 8000;
/** A repeat of the same error inside this window is not sent again. */
export const ERROR_REPEAT_MS = 60_000;
/** At most this many reports per ERROR_REPEAT_MS. */
export const MAX_ERROR_REPORTS = 10;
/** The part of `window` the reporter listens on. */
export interface ErrorTarget {
  addEventListener(type: 'error' | 'unhandledrejection', listener: (event: Event) => void): void;
  removeEventListener(type: 'error' | 'unhandledrejection', listener: (event: Event) => void): void;
}
export interface ErrorReporterOptions {
  api: Pick<ApiClient, 'call'>;
  /** The open screen when the error happened. */
  currentRoute: () => ClientRouteId;
  target?: ErrorTarget;
  /** Defaults to Date.now. */
  now?: () => number;
}
function describe(value: unknown, fallback: string): { message: string; stack?: string } {
  if (value instanceof Error) return { message: String(value), stack: value.stack };
  if (value === undefined || value === null || value === '') return { message: fallback };
  return { message: typeof value === 'string' ? value : String(value) };
}
/** Start listening; the returned function stops. */
export function installErrorReporter({ api, currentRoute, target = window, now = Date.now }: ErrorReporterOptions): () => void {
  const lastSent = new Map<string, number>();
  let windowStart = -Infinity;
  let inWindow = 0;
  const report = (source: 'error' | 'unhandledrejection', found: { message: string; stack?: string }) => {
    const message = found.message.trim().slice(0, MAX_MESSAGE) || 'Unknown error';
    const stack = found.stack ? found.stack.slice(0, MAX_STACK) : undefined;
    const routeId = currentRoute();
    const at = now();
    const key = `${source}\n${routeId}\n${message}`;
    const last = lastSent.get(key);
    if (last !== undefined && at - last < ERROR_REPEAT_MS) return;
    if (at - windowStart >= ERROR_REPEAT_MS) {
      windowStart = at;
      inWindow = 0;
      for (const [k, t] of lastSent) if (at - t >= ERROR_REPEAT_MS) lastSent.delete(k);
    }
    if (inWindow >= MAX_ERROR_REPORTS) return;
    inWindow += 1;
    lastSent.set(key, at);
    void api.call('createClientErrorReport', { routeId, source, message, ...(stack ? { stack } : {}) }).catch(() => {});
  };
  const onError = (event: Event) => {
    const e = event as ErrorEvent;
    report('error', e.error !== undefined && e.error !== null ? describe(e.error, e.message) : describe(e.message, 'Script error'));
  };
  const onRejection = (event: Event) => {
    report('unhandledrejection', describe((event as PromiseRejectionEvent).reason, 'Unhandled promise rejection'));
  };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
