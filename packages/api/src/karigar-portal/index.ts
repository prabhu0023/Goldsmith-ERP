/**
 * The karigar portal operations (EP-20). Read My Bench is the karigar's own; Hand Over is open to
 * every role, a karigar on their own job only (user answer 3).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { handOver } from './hand-over.js';
import { readMyBench } from './read-my-bench.js';
export const karigarPortalHandlers: Handlers<typeof contract> = {
  handOver,
  readMyBench,
};
