/**
 * The request context of a log line (EP-37-S1): the request id, the service writing and, for an
 * API request, the operation and the session's actor. It lives in an AsyncLocalStorage, so code
 * called from a request (service functions, outbox and job writes) finds the id without it being
 * passed down.
 *
 * express.json() runs its callback outside the request's async context, so a request keeps its
 * context on `res.locals` as well; contextOf(res) and runInRequestContext(res, fn) restore it
 * after the body is parsed.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';

export interface RequestContext {
  requestId: string;
  /** api, jobs, notifications, whatsapp, email or live. */
  service: string;
  operation?: string;
  actorId?: string;
  role?: string;
  /** The error code answered to the caller (set by the error middleware). */
  errorCode?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** A new request id: created by the api, never taken from a browser. */
export const newRequestId = (): string => randomUUID();

export function runWithContext<T>(ctx: RequestContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export const currentContext = (): RequestContext | undefined => storage.getStore();

export const currentRequestId = (): string | undefined => storage.getStore()?.requestId;

/** The request's context; one is made (and kept) when the request logger did not run. */
export function contextOf(res: Response): RequestContext {
  const locals = res.locals as { requestContext?: RequestContext };
  locals.requestContext ??= { requestId: newRequestId(), service: 'api' };
  return locals.requestContext;
}

/** Run `fn` in the request's context (after express.json lost it). */
export function runInRequestContext<T>(res: Response, fn: () => T): T {
  return storage.run(contextOf(res), fn);
}
