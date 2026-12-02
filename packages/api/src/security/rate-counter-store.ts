/**
 * The shared fixed-window request counters (EP-39-S2, S3) in `rate_limit_counters`. Every api
 * instance counts in the same rows, so a limit holds across instances and restarts. One request's
 * buckets are counted in one multi-row upsert: one round trip, atomic per bucket.
 */
import type pg from 'pg';
type Queryable = pg.Pool | pg.PoolClient;
export interface CountedWindow {
  /** Hits per bucket after this request, in the order of `buckets`. */
  hits: number[];
  windowStart: Date;
  /** The end of the window: the counts start again from 0 after it. */
  windowEnd: Date;
}
/** Count one hit on each bucket (distinct names) in the current window of `windowMs`. */
export async function countHits(
  client: Queryable,
  { shopId, buckets, windowMs, now }: { shopId: string; buckets: readonly string[]; windowMs: number; now: Date },
): Promise<CountedWindow> {
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const windowEnd = new Date(windowStart.getTime() + windowMs);
  if (buckets.length === 0) return { hits: [], windowStart, windowEnd };
  const { rows } = await client.query<{ bucket: string; hits: number }>(
    `insert into rate_limit_counters (shop_id, bucket, window_start, hits, expires_at)
     select $1, b, $3, 1, $4 from unnest($2::text[]) as b
     on conflict (shop_id, bucket, window_start) do update set hits = rate_limit_counters.hits + 1
     returning bucket, hits`,
    [shopId, buckets, windowStart, windowEnd],
  );
  const byBucket = new Map(rows.map((r) => [r.bucket, r.hits]));
  return { hits: buckets.map((b) => byBucket.get(b) ?? 0), windowStart, windowEnd };
}
/** Delete the shop's counters of every window that ended at or before `now`; returns how many. */
export async function deleteExpiredCounters(
  client: Queryable,
  { shopId, now }: { shopId: string; now: Date },
): Promise<number> {
  const { rowCount } = await client.query('delete from rate_limit_counters where shop_id = $1 and expires_at <= $2', [
    shopId,
    now,
  ]);
  return rowCount ?? 0;
}
