/**
 * Wishes (EP-33): the queue and Send now. Sending is the wish-send job (wish-send-job.ts); the
 * 9 am run (jobs/handlers/wishes-9am.ts) and Send now share queueWish.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { listWishesQueue } from './list-wishes-queue.js';
import { sendWishes } from './send-wishes.js';
export { queueWish, WISH_SEND_JOB } from './queue-wish.js';
export { wishSendJob } from './wish-send-job.js';
export function createWishHandlers(): Handlers<typeof contract> {
  return { listWishesQueue, sendWishes };
}
