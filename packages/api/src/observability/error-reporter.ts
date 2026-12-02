/**
 * API error reports (EP-37-S3 AC1, AC4): the app's ErrorLog. toErrorResponse calls it only for an
 * unexpected error (never for a rule refusal, validation or other ApiError), and it writes one
 * line of kind error_report with service api, the release, the request id of the request's own
 * line, the message and the stack, redacted like every line. In the cloud a metric filter on
 * these lines raises the alarm (FU-EP37-02).
 */
import type { ErrorLog } from '../pipeline/api-errors.js';
import type { Logger } from './logger.js';

export const ERROR_REPORT_KIND = 'error_report';

export interface ErrorReporterOptions {
  logger: Logger;
  /** The deployed release (RELEASE_VERSION). */
  release: string;
}

export function createErrorReporter({ logger, release }: ErrorReporterOptions): ErrorLog {
  return (message, err) => {
    const error = err instanceof Error ? err : undefined;
    logger.line({
      kind: ERROR_REPORT_KIND,
      service: 'api',
      release,
      outcome: 'error',
      message: `${message}: ${error ? error.message : String(err)}`,
      stack: error?.stack,
    });
  };
}
