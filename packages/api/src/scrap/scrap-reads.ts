/**
 * Scrap request reads (EP-27-S5). `readScrapRequest` answers the owner, or the person who asked;
 * anyone else on the shop floor is forbidden. `listPendingScrapRequests` is the owner's queue,
 * oldest first (the owner-only rule is the central permission check).
 */
import type { contract } from '@goldsmith/shared';
import { ForbiddenError, NotFoundError } from '../pipeline/api-errors.js';
import { clampPageSize } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { pageOfPendingScrap, readScrapItem, withoutRequesterId } from './scrap-store.js';

export const readScrapRequest: Handler<typeof contract.readScrapRequest> = async (tx, ctx, input) => {
  const item = await readScrapItem(tx.client, ctx.shop, input.requestId, ctx.at);
  if (!item) throw new NotFoundError('Scrap request', input.requestId);
  if (ctx.by.role !== 'owner' && item.requestedById !== ctx.by.id) throw new ForbiddenError();
  return { ok: true, request: withoutRequesterId(item) };
};

export const listPendingScrapRequests: Handler<typeof contract.listPendingScrapRequests> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const { items, nextCursor } = await pageOfPendingScrap(tx.client, ctx.shop, ctx.at, input.cursor, pageSize);
  return { ok: true, items, nextCursor, pageSize };
};
