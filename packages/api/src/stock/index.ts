/** Stock and piece lifecycle (EP-22): the one transition module and the piece write freeze. */
export { type PieceStateChange, updatePieceState } from './update-piece-state.js';
export { assertPieceWritable, type FrozenPieceField } from './piece-guards.js';
