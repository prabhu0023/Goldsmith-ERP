/**
 * The general API limit (EP-39-S3): every rate-limit hook call is counted per signed-in user and
 * per client address in a fixed window, in the shared counter store, so the limit holds across api
 * instances. Read Health is never counted. The client address is keyed on HMAC-SHA256(secret, address)
 * like the sign-in device counter, so no plain address is stored. A refusal carries the seconds left
 * in the window (Retry-After). Values are provisional (API_RATE_*), to tune in staging (FU-108).
 */
import type pg from 'pg';
import { type InstallationShop, installationShop } from '../auth/installation-shop.js';
import { phoneKey } from '../auth/auth-rate-limits.js';
import type { RateLimiter } from '../pipeline/hooks.js';
import type { Clock } from '../pipeline/server-clock.js';
import { countHits } from './rate-counter-store.js';
export interface GeneralRateLimits {
  windowSeconds: number;
  perUser: number;
  perAddress: number;
}
/** Operations the general limit never counts. */
export const GENERAL_LIMIT_EXEMPT: ReadonlySet<string> = new Set(['readHealth']);
export function createGeneralRateLimiter({
  pool,
  clock,
  limits,
  secret,
  shop = installationShop,
}: {
  pool: pg.Pool;
  clock: Clock;
  limits: GeneralRateLimits;
  /** Keys the address HMAC (SESSION_SECRET). */
  secret: string;
  /** The shop the counters belong to (D7: the installation shop). */
  shop?: InstallationShop;
}): RateLimiter {
  const windowMs = limits.windowSeconds * 1000;
  let shopId: string | null = null;
  return async ({ operation, userId, clientAddress }) => {
    if (GENERAL_LIMIT_EXEMPT.has(operation)) return { allowed: true };
    shopId ??= await shop(pool);
    // Before the shop is set up there is nothing to protect and nowhere to count.
    if (shopId === null) return { allowed: true };
    const now = clock.now();
    const addressBucket = `general:address:${phoneKey(secret, clientAddress)}`;
    const buckets = userId === null ? [addressBucket] : [addressBucket, `general:user:${userId}`];
    const { hits, windowEnd } = await countHits(pool, { shopId, buckets, windowMs, now });
    const [addressHits, userHits = 0] = hits;
    if (addressHits <= limits.perAddress && userHits <= limits.perUser) return { allowed: true };
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((windowEnd.getTime() - now.getTime()) / 1000)) };
  };
}
