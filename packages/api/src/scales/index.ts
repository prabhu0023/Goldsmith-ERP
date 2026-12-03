/**
 * The scale registry operations (EP-14-S1, S3 to S10). The picker, last-scale and ceiling
 * operations are for staff and owner; create, update and status are the owner's (the central
 * permission check refuses everyone else before validation, EP-14-S4). `computeCeilingFor` and
 * `checkWeighingScale` are the server functions EP-23 and EP-21 call inside their own transactions.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { computeCeiling } from './ceiling.js';
import { createScale } from './create-scale.js';
import { readMyLastScale, setMyLastScale } from './last-scale.js';
import { listScales } from './list-scales.js';
import { updateScale } from './update-scale.js';
import { updateScaleAssignment } from './update-scale-assignment.js';
import { updateScaleStatus } from './update-scale-status.js';

export { computeCeilingFor } from './ceiling.js';
export { checkWeighingScale, type WeighingScaleCheck } from './check-weighing-scale.js';

export const scaleHandlers: Handlers<typeof contract> = {
  listScales,
  createScale,
  updateScale,
  updateScaleStatus,
  updateScaleAssignment,
  readMyLastScale,
  setMyLastScale,
  computeCeiling,
};
