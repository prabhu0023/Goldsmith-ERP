/**
 * Scrap (EP-27): the request path, the owner's two decisions and the reads; the central
 * permission check decides who may call each operation.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { listAgedPieces } from './list-aged-pieces.js';
import { ownerDeclineScrap } from './owner-decline-scrap.js';
import { ownerScrap } from './owner-scrap.js';
import { requestScrap } from './request-scrap.js';
import { listPendingScrapRequests, readScrapRequest } from './scrap-reads.js';

export const scrapHandlers: Handlers<typeof contract> = {
  requestScrap,
  readScrapRequest,
  listPendingScrapRequests,
  ownerScrap,
  ownerDeclineScrap,
  listAgedPieces,
};
