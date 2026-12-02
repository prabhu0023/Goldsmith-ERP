/**
 * The browser error reporter (EP-37-S3 client half): an uncaught `error` or an
 * `unhandledrejection` becomes one createClientErrorReport call naming the open screen. The server
 * adds who reported (web or portal, the role) and the release; the call is fire-and-forget, so a
 * failed report never raises another error.
 */
import type { ClientRouteId } from '@goldsmith/shared';
import type { ApiClient } from '../api/api-client';
const MAX_MESSAGE = 1000;
const MAX_STACK = 8000;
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
}
function describe(value: unknown, fallback: string): { message: string; stack?: string } {
  if (value instanceof Error) return { message: String(value), stack: value.stack };
  if (value === undefined || value === null || value === '') return { message: fallback };
  return { message: typeof value === 'string' ? value : String(value) };
}
/** Start listening; the returned function stops. */
export function installErrorReporter({ api, currentRoute, target = window }: ErrorReporterOptions): () => void {
  const report = (source: 'error' | 'unhandledrejection', found: { message: string; stack?: string }) => {
    const message = found.message.trim().slice(0, MAX_MESSAGE) || 'Unknown error';
    const stack = found.stack ? found.stack.slice(0, MAX_STACK) : undefined;
    void api.call('createClientErrorReport', { routeId: currentRoute(), source, message, ...(stack ? { stack } : {}) }).catch(() => {});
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
