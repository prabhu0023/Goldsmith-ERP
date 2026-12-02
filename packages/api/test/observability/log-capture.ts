/** A logger that keeps its JSON lines in memory, for the EP-37 tests. */
import { createLogger, type Logger } from '../../src/observability/logger.js';

export type LogLine = Record<string, unknown> & { requestId: string | null; service: string; operation: string | null };

export interface LogCapture {
  logger: Logger;
  /** The raw JSON lines, as written. */
  raw: string[];
  lines(): LogLine[];
  /** Resolves with the matching lines once there is one (a request's line is written when its response ends). */
  waitFor(match: (line: LogLine) => boolean, timeoutMs?: number): Promise<LogLine[]>;
}

export function captureLogger(): LogCapture {
  const raw: string[] = [];
  const lines = (): LogLine[] => raw.map((l) => JSON.parse(l) as LogLine);
  return {
    logger: createLogger({ write: (l) => raw.push(l) }),
    raw,
    lines,
    async waitFor(match, timeoutMs = 2000) {
      const until = Date.now() + timeoutMs;
      for (;;) {
        const found = lines().filter(match);
        if (found.length > 0 || Date.now() > until) return found;
        await new Promise((r) => setTimeout(r, 5));
      }
    },
  };
}
