/**
 * Piece sets: a named group of pieces sold as one stock-out. Staff and owner, by the central
 * permission check. The set types are a reference list (`listReference` with `setTypes`), kept by
 * the owner through the existing list operations.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { createSet } from './create-set.js';
import { sellSet } from './sell-set.js';
import { addPieceToSet, removePieceFromSet, swapSetPiece } from './set-pieces.js';
import { listSets, readSet } from './set-reads.js';

export const setHandlers: Handlers<typeof contract> = {
  createSet,
  listSets,
  readSet,
  addPieceToSet,
  removePieceFromSet,
  swapSetPiece,
  sellSet,
};
