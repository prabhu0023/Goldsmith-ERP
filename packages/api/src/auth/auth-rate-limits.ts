/**
 * Sign-in and reset-link rate limits (EP-04-S9). Fixed-window counters in PostgreSQL
 * (`rate_limit_counters`, the store shared with the general limit, EP-39-S2), so they survive a
 * restart and are shared by api instances. Counted per
 * phone and per device (the client address), both keyed on HMAC-SHA256(SESSION_SECRET, value):
 * a phone has low entropy and a plain hash of it is easy to reverse. The counters are written in
 * one committed statement, before any user lookup, password check, link or email.
 */
import { createHmac } from 'node:crypto';
import type pg from 'pg';
import type { AuthLimitsConfig } from '../config.js';
import { AuthRateLimitedError } from '../pipeline/api-errors.js';
import { countHits } from '../security/rate-counter-store.js';

export type AuthLimits = AuthLimitsConfig;

/** HMAC-SHA256 hex of a phone number or client address. */
export function phoneKey(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

export type AuthLimitKind = 'sign_in' | 'reset';

/** Count this request; throws AuthRateLimitedError when the phone or the device is over its limit. */
export async function checkAuthLimits(
  pool: pg.Pool,
  {
    shopId,
    kind,
    phoneHash,
    deviceHash,
    now,
    limits,
  }: { shopId: string; kind: AuthLimitKind; phoneHash: string; deviceHash: string; now: Date; limits: AuthLimits },
): Promise<void> {
  const windowMs = limits.windowMinutes * 60_000;
  const perPhone = kind === 'sign_in' ? limits.signInPerPhone : limits.resetPerPhone;
  const perDevice = kind === 'sign_in' ? limits.signInPerDevice : limits.resetPerDevice;
  const {
    hits: [phoneHits, deviceHits],
  } = await countHits(pool, {
    shopId,
    buckets: [`${kind}:phone:${phoneHash}`, `${kind}:device:${deviceHash}`],
    windowMs,
    now,
  });
  if (phoneHits > perPhone || deviceHits > perDevice) throw new AuthRateLimitedError();
}
