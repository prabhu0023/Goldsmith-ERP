/**
 * The owner's Decisions home (EP-32): the queue of cards and the blocks under them, all owner only.
 * The other four reads are stubs until they are built.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { readOwnerQueue } from './read-owner-queue.js';

const notBuilt = async (): Promise<never> => {
  throw new Error('not built');
};

export const decisionsHandlers: Handlers<typeof contract> = {
  readOwnerQueue,
  readWentThroughToday: notBuilt,
  readGoldLocations: notBuilt,
  listKarigarsWorstFirst: notBuilt,
  readAgeingAlert: notBuilt,
};
