/**
 * The deletion request operations (EP-39-S7, S8) and the deletion-run job (S9). Staff and owner
 * record and list requests; only the owner decides (the central permission check refuses a
 * karigar, and staff on a decision, before any validation).
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { createDeletionRequest } from './create-deletion-request.js';
import { decideDeletionRequest } from './decide-deletion-request.js';
import { listDeletionRequests } from './list-deletion-requests.js';
export { DELETION_RUN_JOB, type DeletionRunDeps, deletionRunJob, runDeletion } from './deletion-run.js';
export const privacyHandlers: Handlers<typeof contract> = {
  createDeletionRequest,
  listDeletionRequests,
  decideDeletionRequest,
};
