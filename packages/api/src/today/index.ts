/** Staff Today home (EP-31): the reads that build the home screen on the server. */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { readShowcaseFigures } from './read-showcase-figures.js';
import { readTodayCards } from './read-today-cards.js';
export const todayHandlers: Handlers<typeof contract> = { readTodayCards, readShowcaseFigures };
