/**
 * Touch estimates: the estimate operations and their reads; the central permission check decides
 * who may call each one. The sale of an approved estimate is `stockOut` with an estimateId
 * (stock/stock-out.ts).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { approveEstimate } from './approve-estimate.js';
import { createEstimate } from './create-estimate.js';
import { listEstimates } from './list-estimates.js';
import { readEstimate } from './read-estimate.js';

export const estimateHandlers: Handlers<typeof contract> = {
  createEstimate,
  approveEstimate,
  listEstimates,
  readEstimate,
};
