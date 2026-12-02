/**
 * Stock and piece lifecycle (EP-22): the one transition module, the piece write freeze, and the
 * stock reads (List Pieces, Read Stock totals), and the sale (Create Stock-out, List Sellers; EP-26),
 * staff and owner by the central permission check.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { listPieces } from './list-pieces.js';
import { listSellers } from './list-sellers.js';
import { readStockTotals } from './read-stock-totals.js';
import { stockOut } from './stock-out.js';
export { type PieceStateChange, updatePieceState } from './update-piece-state.js';
export { assertPieceWritable, type FrozenPieceField } from './piece-guards.js';
export const stockHandlers: Handlers<typeof contract> = { listPieces, readStockTotals, stockOut, listSellers };
