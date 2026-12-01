/**
 * The scale registry operations (EP-14-S1, S9, S10). Staff and owner (the central permission
 * check refuses a karigar). `computeCeilingFor` and `checkWeighingScale` are the server functions
 * EP-23 and EP-21 call inside their own transactions.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { computeCeiling } from './ceiling.js';
import { readMyLastScale, setMyLastScale } from './last-scale.js';
import { listScales } from './list-scales.js';

export { computeCeilingFor } from './ceiling.js';
export { checkWeighingScale, type WeighingScaleCheck } from './check-weighing-scale.js';

export const scaleHandlers: Handlers<typeof contract> = {
  listScales,
  readMyLastScale,
  setMyLastScale,
  computeCeiling,
};
