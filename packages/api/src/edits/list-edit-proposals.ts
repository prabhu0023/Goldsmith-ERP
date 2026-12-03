/**
 * List Open edit proposals (EP-25-S4 AC2, AC3, AC5): the owner's queue of `proposed` and
 * `token_sent` proposals, oldest first on (proposed_at, id), keyset paged with the shared cursor.
 * A decided proposal leaves the list. Owner only, by the central permission check.
 */
import type { contract } from '@goldsmith/shared';
import { clampPageSize } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { OPEN_EDIT_STATUSES, pageOfEdits } from './edit-store.js';
export const listEditProposals: Handler<typeof contract.listEditProposals> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const { items, nextCursor } = await pageOfEdits(tx.client, ctx.shop, {
    where: 'e.status = any($2::text[])',
    params: [OPEN_EDIT_STATUSES],
    sortColumn: 'proposed_at',
    direction: 'asc',
    cursor: input.cursor,
    pageSize,
  });
  return { ok: true, items, nextCursor, pageSize };
};
