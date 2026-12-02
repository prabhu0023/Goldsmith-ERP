/**
 * Request metrics (EP-37-S9): the request logger adds every finished request to an in-memory
 * count per UTC minute, service, operation and outcome; `flush` upserts the counts into
 * request_metrics for the installation's shop (the api serves one shop) and clears them. The api
 * flushes every minute and on shutdown; ops:dashboard reads the table.
 *
 * Only counts and total duration are kept: no actor, request id or input. A path the router did
 * not name (`METHOD /path`) is counted as `other`, so a scan of random paths cannot grow the
 * table. Flushing never throws: a failure is logged and those counts are dropped.
 */
import type pg from 'pg';
import { installationShopId } from './alerts/alert-route.js';
import type { Logger, LogOutcome } from './logger.js';
export const OTHER_OPERATION = 'other';
/** How often the api writes its counts: once a minute. */
export const REQUEST_METRICS_FLUSH_MS = 60_000;
export interface RequestSample {
  service: string;
  operation: string;
  outcome: LogOutcome;
  durationMs: number;
}
export interface RequestMetrics {
  record(sample: RequestSample): void;
  /** Write the counts so far; returns the rows written (0 when there was nothing or it failed). */
  flush(pool: pg.Pool): Promise<number>;
}
export interface RequestMetricsOptions {
  logger: Logger;
  /** Wall clock for the minute a request is counted in. */
  now?: () => Date;
  /** The shop the counts are written for; unset = the installation's shop. */
  shopId?: string;
}
interface Bucket {
  minute: Date;
  service: string;
  operation: string;
  outcome: LogOutcome;
  count: number;
  totalMs: number;
}
const MINUTE_MS = 60_000;
/** A router-named operation is kept; `GET /some/path` becomes `other`. */
export const metricOperation = (operation: string): string => (operation.includes(' ') ? OTHER_OPERATION : operation);
export function createRequestMetrics({ logger, now = () => new Date(), shopId: fixedShopId }: RequestMetricsOptions): RequestMetrics {
  let buckets = new Map<string, Bucket>();
  return {
    record({ service, operation, outcome, durationMs }) {
      const minute = new Date(Math.floor(now().getTime() / MINUTE_MS) * MINUTE_MS);
      const op = metricOperation(operation);
      const key = `${minute.getTime()}|${service}|${op}|${outcome}`;
      const bucket = buckets.get(key);
      const ms = Math.max(0, Math.round(durationMs));
      if (bucket) {
        bucket.count += 1;
        bucket.totalMs += ms;
      } else {
        buckets.set(key, { minute, service, operation: op, outcome, count: 1, totalMs: ms });
      }
    },
    async flush(pool) {
      const rows = [...buckets.values()];
      buckets = new Map();
      if (rows.length === 0) return 0;
      try {
        const shopId = fixedShopId ?? (await installationShopId(pool));
        if (shopId === null) return 0;
        await pool.query(
          `insert into request_metrics (shop_id, minute, service, operation, outcome, count, total_ms)
           select $1::uuid, * from unnest($2::timestamptz[], $3::text[], $4::text[], $5::text[], $6::int[], $7::bigint[])
           on conflict (shop_id, minute, service, operation, outcome)
           do update set count = request_metrics.count + excluded.count, total_ms = request_metrics.total_ms + excluded.total_ms`,
          [
            shopId,
            rows.map((r) => r.minute),
            rows.map((r) => r.service),
            rows.map((r) => r.operation),
            rows.map((r) => r.outcome),
            rows.map((r) => r.count),
            rows.map((r) => r.totalMs),
          ],
        );
        return rows.length;
      } catch (err) {
        logger.line({ requestId: null, service: 'metrics', operation: 'flush', outcome: 'error', detail: { droppedRows: rows.length, error: err } });
        return 0;
      }
    },
  };
}
