/**
 * Deletes the rate-limit counters of finished windows (EP-39-S2, S3), every 60 minutes. A counter
 * is only a request count, not a business record, so the job writes no audit entry.
 */
import type { JobDefinition } from '../jobs/job-definition.js';
import { deleteExpiredCounters } from './rate-counter-store.js';
export const RATE_COUNTER_CLEANUP_JOB = 'rate-counter-cleanup';
export const rateCounterCleanupJob: JobDefinition = {
  name: RATE_COUNTER_CLEANUP_JOB,
  label: 'rate-limit cleanup',
  schedule: { kind: 'every', minutes: 60 },
  maxAttempts: 3,
  async handler(tx, ctx) {
    await deleteExpiredCounters(tx.client, { shopId: ctx.shop.shopId, now: ctx.now });
  },
};
