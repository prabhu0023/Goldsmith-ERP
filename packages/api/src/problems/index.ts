/**
 * Stop the line (EP-24): raise a problem on a parcel, a job or a piece, the owner's clear, and the
 * open-problem reads.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { clearProblem } from './clear-problem.js';
import { listOpenProblems } from './list-open-problems.js';
import { raiseProblem } from './raise-problem.js';
import { readProblemsOn } from './read-problems-on.js';
export const problemHandlers: Handlers<typeof contract> = { raiseProblem, clearProblem, listOpenProblems, readProblemsOn };
