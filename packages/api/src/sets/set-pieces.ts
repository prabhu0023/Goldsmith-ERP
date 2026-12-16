/**
 * Change the pieces of an open set: Add Piece To Set, Remove Piece From Set and Swap Set Piece.
 * Each locks the set first, then the pieces in tag order, refuses a sold set, and in the same
 * transaction writes one entry (`set_piece_added`, `set_piece_removed`, `set_piece_swapped`),
 * raises the set's version and records one live event.
 *
 * A piece goes into a set only while it is in stock and in no other set (the table's unique key
 * is the last guard). A piece that stops being in stock later stays in the set, so the person
 * sees which one it is and removes or swaps it before the sale. Adding a piece already in the set
 * changes nothing and writes no entry; so does nothing else here. A swapped-in piece takes the
 * place of the piece it replaces.
 */
import type { contract } from '@goldsmith/shared';
import { DomainError } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
import {
  loadMembers,
  lockPieceByTag,
  lockPiecesByTags,
  lockSet,
  type PieceRow,
  SET_MESSAGES,
  type SetRow,
  setOfPiece,
  touchSet,
} from './set-store.js';

const assertOpen = (set: SetRow): void => {
  if (set.status === 'sold') throw new DomainError(SET_MESSAGES.soldSet(set.code));
};

/** The piece may go into this set: in stock, and in no other set. Returns false when it is already in this one. */
async function assertAddable(tx: Tx, ctx: OperationCtx, set: SetRow, piece: PieceRow): Promise<boolean> {
  const holder = await setOfPiece(tx, ctx, piece.id);
  if (holder?.set_id === set.id) return false;
  if (holder) throw new DomainError(SET_MESSAGES.inAnotherSet(piece.tag_no, holder.code));
  if (piece.status !== 'in_stock') throw new DomainError(SET_MESSAGES.notInStock(piece.tag_no));
  return true;
}

const tagsOf = async (tx: Tx, ctx: OperationCtx, setId: string): Promise<string[]> => (await loadMembers(tx, ctx, setId)).map((m) => m.tag_no);

export const addPieceToSet: Handler<typeof contract.addPieceToSet> = async (tx, ctx, input) => {
  const set = await lockSet(tx, ctx, input.setId);
  assertOpen(set);
  const piece = await lockPieceByTag(tx, ctx, input.tagNo);
  if (!(await assertAddable(tx, ctx, set, piece))) {
    auditNoChange(tx.client);
    return { ok: true };
  }
  const before = await tagsOf(tx, ctx, set.id);
  // Two sets adding the same piece at once: the unique key lets one win, the other is told which set holds it.
  const inserted = await tx.client.query(
    `insert into piece_set_pieces (shop_id, set_id, piece_id, position, added_at)
     values ($1, $2, $3, (select coalesce(max(position) + 1, 0) from piece_set_pieces where set_id = $2), $4)
     on conflict (shop_id, piece_id) do nothing`,
    [ctx.shop.shopId, set.id, piece.id, ctx.at],
  );
  if (inserted.rowCount === 0) {
    const holder = await setOfPiece(tx, ctx, piece.id);
    throw new DomainError(SET_MESSAGES.inAnotherSet(piece.tag_no, holder?.code ?? 'another set'));
  }
  const after = [...before, piece.tag_no];
  await auditChange(tx, ctx, {
    kind: 'set_piece_added',
    entityId: set.code,
    ref: piece.tag_no,
    summary: `${piece.tag_no} added to set ${set.code} ${set.name}`,
    before: { tags: before },
    after: { tags: after },
  });
  await touchSet(tx, ctx, set, [piece.tag_no]);
  return { ok: true };
};

export const removePieceFromSet: Handler<typeof contract.removePieceFromSet> = async (tx, ctx, input) => {
  const set = await lockSet(tx, ctx, input.setId);
  assertOpen(set);
  const piece = await lockPieceByTag(tx, ctx, input.tagNo);
  const before = await tagsOf(tx, ctx, set.id);
  const removed = await tx.client.query(`delete from piece_set_pieces where shop_id = $1 and set_id = $2 and piece_id = $3`, [
    ctx.shop.shopId,
    set.id,
    piece.id,
  ]);
  if (removed.rowCount === 0) throw new DomainError(SET_MESSAGES.notInSet(piece.tag_no, set.code));
  await auditChange(tx, ctx, {
    kind: 'set_piece_removed',
    entityId: set.code,
    ref: piece.tag_no,
    summary: `${piece.tag_no} removed from set ${set.code} ${set.name}`,
    before: { tags: before },
    after: { tags: before.filter((t) => t !== piece.tag_no) },
  });
  await touchSet(tx, ctx, set, [piece.tag_no]);
  return { ok: true };
};

export const swapSetPiece: Handler<typeof contract.swapSetPiece> = async (tx, ctx, input) => {
  const set = await lockSet(tx, ctx, input.setId);
  assertOpen(set);
  const pieces = await lockPiecesByTags(tx, ctx, [input.removeTagNo, input.addTagNo]);
  const out = pieces.get(input.removeTagNo) as PieceRow;
  const incoming = pieces.get(input.addTagNo) as PieceRow;
  if (out.id === incoming.id) throw new DomainError(SET_MESSAGES.sameTag);
  const members = await loadMembers(tx, ctx, set.id);
  const place = members.find((m) => m.piece_id === out.id);
  if (!place) throw new DomainError(SET_MESSAGES.notInSet(out.tag_no, set.code));
  if (members.some((m) => m.piece_id === incoming.id)) throw new DomainError(SET_MESSAGES.alreadyInSet(incoming.tag_no, set.code));
  await assertAddable(tx, ctx, set, incoming);
  await tx.client.query(`delete from piece_set_pieces where shop_id = $1 and set_id = $2 and piece_id = $3`, [ctx.shop.shopId, set.id, out.id]);
  await tx.client.query(
    `insert into piece_set_pieces (shop_id, set_id, piece_id, position, added_at) values ($1, $2, $3, $4, $5)`,
    [ctx.shop.shopId, set.id, incoming.id, place.position, ctx.at],
  );
  const before = members.map((m) => m.tag_no);
  await auditChange(tx, ctx, {
    kind: 'set_piece_swapped',
    entityId: set.code,
    ref: incoming.tag_no,
    summary: `${out.tag_no} swapped for ${incoming.tag_no} in set ${set.code} ${set.name}`,
    before: { tags: before },
    after: { tags: before.map((t) => (t === out.tag_no ? incoming.tag_no : t)) },
  });
  await touchSet(tx, ctx, set, [out.tag_no, incoming.tag_no]);
  return { ok: true };
};
