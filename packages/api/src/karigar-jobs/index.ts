/**
 * The order copy and karigar job operations (EP-19). Owner and staff send and read jobs; accept,
 * start and mark ready are open to every role, a karigar on their own job only (decision 3b).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import type { UserHandlerDeps } from '../users/index.js';
import { createCreateOrderCopyAndJob } from './create-order-copy-and-job.js';
import { acceptJob, markJobReady, startJob } from './job-transitions.js';
import { readJob } from './read-job.js';
import { readSuggestedGold } from './read-suggested-gold.js';

export function createJobHandlers(deps: UserHandlerDeps): Handlers<typeof contract> {
  const log = (line: string) => (deps.log ?? console.error)(line, '');
  return {
    createOrderCopyAndJob: createCreateOrderCopyAndJob(log),
    readJob,
    readSuggestedGold,
    acceptJob,
    startJob,
    markJobReady,
  };
}
