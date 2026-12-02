/**
 * List Piece edit history (EP-25-S13): a piece's applied, refused and void proposals, newest
 * decision first on (decided_at, id), keyset paged, and its open proposal apart (shown as "Waiting
 * for the owner", not as history). Staff and owner, by the central permission check. No token data.
 */
import { type contract, normaliseTagNumber } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import { clampPageSize } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { OPEN_EDIT_STATUSES, pageOfEdits } from './edit-store.js';
export const listPieceEditHistory: Handler<typeof contract.listPieceEditHistory> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const tagNo = normaliseTagNumber(input.tagNo);
  const piece = await tx.client.query<{ id: string }>('select id from pieces where shop_id = $1 and tag_no = $2', [shopId, tagNo]);
  if (!piece.rows[0]) throw new NotFoundError('Piece', tagNo);
  const pieceId = piece.rows[0].id;
  const pageSize = clampPageSize(input.pageSize);
  const { items, nextCursor } = await pageOfEdits(tx.client, ctx.shop, {
    where: `e.piece_id = $2 and e.status in ('applied', 'refused', 'void')`,
    params: [pieceId],
    sortColumn: 'decided_at',
    direction: 'desc',
    cursor: input.cursor,
    pageSize,
  });
  const { rows } = await tx.client.query<{
    code: string;
    field: 'grossG' | 'stoneG' | 'stoneCount' | 'purity' | 'huid' | 'name';
    status: 'proposed' | 'token_sent';
    proposed_by_name: string;
  }>(
    `select e.code, e.field, e.status, coalesce(e.proposed_by_name, u.name, '') as proposed_by_name
       from piece_edits e
       left join users u on u.shop_id = e.shop_id and u.id = e.proposed_by_id
      where e.shop_id = $1 and e.piece_id = $2 and e.status = any($3::text[])
      order by e.proposed_at, e.id limit 1`,
    [shopId, pieceId, OPEN_EDIT_STATUSES],
  );
  const open = rows[0]
    ? { editId: rows[0].code, field: rows[0].field, proposedBy: { name: rows[0].proposed_by_name }, status: rows[0].status }
    : null;
  return { ok: true, items, nextCursor, pageSize, open };
};
