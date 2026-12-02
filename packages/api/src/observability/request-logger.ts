/**
 * The request logger (EP-37-S1 AC1, AC3, AC4): the app's first middleware. It gives each request
 * a new request id (a browser's X-Request-Id header is ignored, never trusted), answers it in the
 * X-Request-Id response header, and runs the rest of the request in its context. When the
 * response ends it writes exactly one line with service api, the operation, the session's actor,
 * the outcome and the duration:
 *   - status below 400: ok;
 *   - 4xx: refused, with the code answered to the caller (rule_refused, validation, ...), so a
 *     refusal is not counted as an error;
 *   - 5xx: error (the error report carries the same request id).
 */
import type { Request, RequestHandler } from 'express';
import type { Logger, LogOutcome } from './logger.js';
import { newRequestId, type RequestContext, runWithContext } from './request-context.js';
import type { RequestMetrics } from './request-metrics.js';

export const REQUEST_ID_HEADER = 'X-Request-Id';

export interface RequestLoggerOptions {
  logger: Logger;
  /** A monotonic millisecond clock for the duration. */
  now?: () => number;
  /** Per-minute request counts for the dashboards (EP-37-S9); unset = not counted. */
  metrics?: RequestMetrics;
}

/** The operation a request is for, when the router did not name it. */
export function operationOfPath(req: Request): string {
  const path = (req.originalUrl ?? req.url).split('?')[0];
  const named = /^\/api\/(?:ops|auth)\/([^/]+)$/.exec(path);
  if (named) return named[1];
  if (path === '/health') return 'readHealth';
  if (path === '/api/live') return 'liveStream';
  return `${req.method} ${path}`;
}

const outcomeOf = (status: number): LogOutcome => (status < 400 ? 'ok' : status < 500 ? 'refused' : 'error');

export function requestLogger({ logger, now = () => performance.now(), metrics }: RequestLoggerOptions): RequestHandler {
  return (req, res, next) => {
    const started = now();
    const ctx: RequestContext = { requestId: newRequestId(), service: 'api' };
    res.locals.requestContext = ctx;
    res.setHeader(REQUEST_ID_HEADER, ctx.requestId);
    let written = false;
    const writeLine = (): void => {
      if (written) return;
      written = true;
      const outcome = outcomeOf(res.statusCode);
      const operation = ctx.operation ?? operationOfPath(req);
      const durationMs = Math.round(now() - started);
      logger.line({
        requestId: ctx.requestId,
        service: 'api',
        operation,
        actorId: ctx.actorId,
        role: ctx.role,
        outcome,
        code: outcome === 'ok' ? undefined : (ctx.errorCode ?? String(res.statusCode)),
        durationMs,
      });
      metrics?.record({ service: 'api', operation, outcome, durationMs });
    };
    // close also covers a stream (the live channel) the client ended.
    res.once('finish', writeLine);
    res.once('close', writeLine);
    runWithContext(ctx, next);
  };
}
