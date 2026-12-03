/**
 * The owner's Decisions home (EP-32): the queue of cards and the blocks under them, all owner only.
 * Stubs until the reads are built (FEAT-001 steps 4 and 5).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';

const notBuilt = async (): Promise<never> => {
  throw new Error('not built');
};

export const decisionsHandlers: Handlers<typeof contract> = {
  readOwnerQueue: notBuilt,
  readWentThroughToday: notBuilt,
  readGoldLocations: notBuilt,
  listKarigarsWorstFirst: notBuilt,
  readAgeingAlert: notBuilt,
};
