/**
 * Scrap (EP-27): the request path and its reads. The owner's decisions arrive with the next
 * feature; the central permission check decides who may call each operation.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { requestScrap } from './request-scrap.js';
import { listPendingScrapRequests, readScrapRequest } from './scrap-reads.js';

export const scrapHandlers: Handlers<typeof contract> = {
  requestScrap,
  readScrapRequest,
  listPendingScrapRequests,
};
