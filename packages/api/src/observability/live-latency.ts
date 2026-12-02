/**
 * The live-delivery check (EP-37-S7 AC3), run by `ops:watch`: the median delivery time of the
 * sampled live events in the last LIVE_LATENCY_WINDOW_MINUTES (answered 15), catch-up replays
 * left out (S7 AC4). With at least LIVE_LATENCY_MIN_SAMPLES rows (answered 20) and a median over
 * the 1 s target it raises live_latency; repeats inside the route's group window add to the count.
 */
import type pg from 'pg';
import type { AlertRoute } from './alerts/alert-route.js';
const MIN = 60_000;
export const LIVE_LATENCY_TARGET_MS = 1000;
export interface LiveLatencyOptions {
  route: AlertRoute;
  windowMinutes: number;
  minSamples: number;
  targetMs?: number;
}
export interface LiveLatencyResult {
  shopId: string;
  samples: number;
  /** Null when there were no samples. */
  medianMs: number | null;
  alerted: boolean;
}
export async function checkLiveLatency(pool: pg.Pool, shopId: string, now: Date, options: LiveLatencyOptions): Promise<LiveLatencyResult> {
  const targetMs = options.targetMs ?? LIVE_LATENCY_TARGET_MS;
  const { rows } = await pool.query<{ samples: string; median: number | null }>(
    `select count(*) as samples, percentile_cont(0.5) within group (order by value_ms) as median
       from client_timings
      where shop_id = $1 and type = 'live_event' and not catch_up and at > $2 and at <= $3`,
    [shopId, new Date(now.getTime() - options.windowMinutes * MIN), now],
  );
  const samples = Number(rows[0]?.samples ?? 0);
  const median = rows[0]?.median === null || rows[0]?.median === undefined ? null : Number(rows[0].median);
  const medianMs = median === null ? null : Math.round(median);
  const alerted = samples >= options.minSamples && median !== null && median > targetMs;
  if (alerted) {
    await options.route.raise({
      shopId,
      kind: 'live_latency',
      subject: 'live updates are slow',
      severity: 'normal',
      message: `The median live-event delivery was ${medianMs} ms over the last ${options.windowMinutes} minutes (${samples} samples; target ${targetMs} ms).`,
      groupKey: 'live_latency',
    });
  }
  return { shopId, samples, medianMs, alerted };
}
/** Run the check for every shop (or the given ones). */
export async function checkLiveLatencyAll(
  pool: pg.Pool,
  now: Date,
  options: LiveLatencyOptions & { shopIds?: readonly string[] },
): Promise<LiveLatencyResult[]> {
  const ids = options.shopIds ?? (await pool.query<{ id: string }>('select id from shops order by created_at, id')).rows.map((r) => r.id);
  const results: LiveLatencyResult[] = [];
  for (const shopId of ids) results.push(await checkLiveLatency(pool, shopId, now, options));
  return results;
}
