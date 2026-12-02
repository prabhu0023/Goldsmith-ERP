/**
 * The karigar portal operations (EP-20). Read My Bench and Update Job Note are the karigar's own;
 * Hand Over and Raise a Problem are open to every role, a karigar on their own job only (user
 * answer 3, EP-20-S8).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { handOver } from './hand-over.js';
import { raiseProblem } from './raise-problem.js';
import { readMyBench } from './read-my-bench.js';
import { updateJobNote } from './update-job-note.js';
export const karigarPortalHandlers: Handlers<typeof contract> = {
  handOver,
  readMyBench,
  updateJobNote,
  raiseProblem,
};
