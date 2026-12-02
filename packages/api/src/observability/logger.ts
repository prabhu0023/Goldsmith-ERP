/**
 * The structured logger (EP-37-S1, S2): one JSON object per line on stdout. Each line carries the
 * UTC time and, when it does not name its request id, the request id, service, operation and
 * actor of the current request context. Every line is passed through the shared redaction (redactLogValue) before it
 * is written, so no call site can leak a password, link, token, phone, email address or name.
 * Locally the lines are read on stdout; in the cloud they are shipped to the log service
 * (FU-EP37-01).
 */
import { redactLogValue } from '@goldsmith/shared';
import { currentContext } from './request-context.js';

export type LogOutcome = 'ok' | 'refused' | 'error';

export interface LogFields {
  /** Null: the line belongs to no request (not the current context's). */
  requestId?: string | null;
  service?: string;
  operation?: string;
  actorId?: string;
  role?: string;
  outcome?: LogOutcome;
  /** The refusal or error code. */
  code?: string;
  durationMs?: number;
  detail?: unknown;
  /** Other top-level fields (an error report's kind, release, message, stack). */
  [field: string]: unknown;
}

export interface Logger {
  line(fields: LogFields): void;
  /** A line with outcome error for an unexpected failure outside a request's own line. */
  error(message: string, err: unknown): void;
}

export interface LoggerOptions {
  /** Receives each JSON line; defaults to stdout. */
  write?: (line: string) => void;
  now?: () => Date;
}

const stdoutWrite = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

export function createLogger(options: LoggerOptions = {}): Logger {
  const write = options.write ?? stdoutWrite;
  const now = options.now ?? (() => new Date());
  function line(fields: LogFields): void {
    // A line that names its request id says everything itself: a background pass woken inside
    // some request must not borrow that request's actor.
    const ctx = fields.requestId === undefined ? currentContext() : undefined;
    const { requestId, service, operation, actorId, role, outcome, code, durationMs, detail, ...rest } = fields;
    const entry = {
      time: now().toISOString(),
      requestId: requestId !== undefined ? requestId : (ctx?.requestId ?? null),
      service: service ?? ctx?.service ?? 'api',
      operation: operation ?? ctx?.operation ?? null,
      actorId: actorId ?? ctx?.actorId,
      role: role ?? ctx?.role,
      outcome,
      code,
      durationMs,
      detail,
      ...rest,
    };
    write(JSON.stringify(redactLogValue(entry)));
  }
  return {
    line,
    error(message, err) {
      line({ outcome: 'error', detail: { message, error: err } });
    },
  };
}

/** The process's logger: JSON lines on stdout. */
export const defaultLogger: Logger = createLogger();

/** A logger that writes nothing (tests that do not read the lines). */
export const silentLogger: Logger = { line() {}, error() {} };
