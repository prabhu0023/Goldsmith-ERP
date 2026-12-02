/**
 * Stop the line (EP-24): raise a problem on a parcel, a job or a piece. Clearing and the problem
 * reads follow (FEAT-003).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { raiseProblem } from './raise-problem.js';
export const problemHandlers: Handlers<typeof contract> = { raiseProblem };
