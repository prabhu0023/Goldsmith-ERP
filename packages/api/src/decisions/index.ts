/**
 * The owner's Decisions home (EP-32): the queue of cards and the blocks under it. All five reads
 * are owner only (the permission list answers staff and karigars before a handler runs).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { listKarigarsWorstFirst } from './list-karigars-worst-first.js';
import { readAgeingAlert } from './read-ageing-alert.js';
import { readGoldLocations } from './read-gold-locations.js';
import { readOwnerQueue } from './read-owner-queue.js';
import { readWentThroughToday } from './read-went-through-today.js';

export const decisionsHandlers: Handlers<typeof contract> = {
  readOwnerQueue,
  readWentThroughToday,
  readGoldLocations,
  listKarigarsWorstFirst,
  readAgeingAlert,
};
