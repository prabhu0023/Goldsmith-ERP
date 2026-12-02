/**
 * Pipeline hooks later epics fill in: the rate limiter (EP-03-S11, values in EP-39) and the
 * permission check (EP-03-S3 rule, rules in EP-05). The rate limiter default allows everything.
 * The app's permission default is matrixPermissionCheck (auth/permission-check.ts), driven by the
 * shared permission list; allowAllPermissions is kept for tests that exercise the pipeline alone.
 */
import type { Actor } from '@goldsmith/shared';

/** What the rate limiter sees: never the request body. */
export interface RateLimitInfo {
  operation: string;
  /** The caller's user id when signed in, else null. */
  userId: string | null;
  clientAddress: string;
}

/** A refusal may say how many seconds until the caller may try again (the Retry-After header). */
export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}
export type RateLimiter = (info: RateLimitInfo) => RateLimitResult | Promise<RateLimitResult>;

export const allowAllRateLimiter: RateLimiter = () => ({ allowed: true });

/** Runs after the actor is set, before the service function. Throw ForbiddenError to refuse. */
export type PermissionCheck = (operation: string, actor: Actor) => void | Promise<void>;

export const allowAllPermissions: PermissionCheck = () => {};
