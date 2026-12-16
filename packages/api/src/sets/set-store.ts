/**
 * Shared pieces of the set handlers: the sentences a refused set change gets, the locked read of
 * one set, its pieces in the order added, and the live event every change records.
 *
 * Lock order is the set row first, then the pieces in tag order (as stockOut locks pieces), so a
 * set change and a sale of one of its pieces wait for each other and never deadlock.
 */
import { scannedTagNumber } from '@goldsmith/shared';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';

export const SET_NAME_MAX = 120;

export const SET_MESSAGES = {
  nameRequired: 'Give the set a name.',
  nameTooLong: `Keep the set name to ${SET_NAME_MAX} characters or fewer.`,
  /** "Sold sets stay as they are." */
  soldSet: (code: string): string => `${code} is sold, so it cannot be changed.`,
  notInStock: (tag: string): string => `${tag} is not in stock, so it cannot go into a set.`,
  inAnotherSet: (tag: string, code: string): string => `${tag} is already in ${code}. Take it out there first.`,
  notInSet: (tag: string, code: string): string => `${tag} is not in ${code}.`,
  alreadyInSet: (tag: string, code: string): string => `${tag} is already in ${code}.`,
  alreadySold: (code: string): string => `${code} is already sold.`,
  sameTag: 'Pick a different piece to swap in.',
  emptySet: (code: string): string => `${code} has no pieces. Add the pieces that are leaving.`,
  /** "Not in stock: TAG-1, TAG-2. Remove or replace them, then sell the set again." */
  missing: (tags: readonly string[]): string =>
    `Not in stock: ${tags.join(', ')}. Remove ${tags.length === 1 ? 'it' : 'them'} or swap in ${tags.length === 1 ? 'another piece' : 'other pieces'}, then sell the set again.`,
} as const;

export interface SetRow {
  id: string;
  code: string;
  name: string;
  status: 'open' | 'sold';
  version: number;
  set_type_id: string;
}

/** The set by its code (any case), locked until the transaction ends. An unknown code is not found. */
export async function lockSet(tx: Tx, ctx: OperationCtx, setCode: string): Promise<SetRow> {
  const { rows } = await tx.client.query<SetRow>(
    `select id, code, name, status, version, set_type_id from piece_sets
      where shop_id = $1 and upper(code) = upper($2) for update`,
    [ctx.shop.shopId, setCode.trim()],
  );
  if (!rows[0]) throw new NotFoundError('Set', setCode);
  return rows[0];
}

export interface MemberRow {
  piece_id: string;
  tag_no: string;
  name: string;
  status: 'draft' | 'with_owner' | 'stopped' | 'in_stock' | 'on_approval' | 'billed' | 'scrapped';
  position: number;
  purity: string | null;
  product: string | null;
  gross_units: string;
  pure_units: string;
  photo_file_id: string | null;
}

/** The set's pieces in the order added, with each piece's status now. */
export async function loadMembers(tx: Tx, ctx: OperationCtx, setId: string): Promise<MemberRow[]> {
  const { rows } = await tx.client.query<MemberRow>(
    `select sp.piece_id, p.tag_no, p.name, p.status, sp.position, coalesce(cat.name, p.kind) as product, p.purity, p.gross_units::text as gross_units, (p.gross_units - p.stone_units)::text as pure_units,
            (select f.code from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
              where a.shop_id = p.shop_id and a.piece_id = p.id and a.owner_type = 'piece' and a.role = 'photo' and f.removed_at is null
              order by a.position limit 1) as photo_file_id
       from piece_set_pieces sp
       join pieces p on p.shop_id = sp.shop_id and p.id = sp.piece_id
       left join categories cat on cat.shop_id = p.shop_id and cat.id = p.category_id
      where sp.shop_id = $1 and sp.set_id = $2
      order by sp.position`,
    [ctx.shop.shopId, setId],
  );
  return rows;
}

export interface PieceRow {
  id: string;
  tag_no: string;
  status: MemberRow['status'];
}

/** One piece by the tag as typed or scanned (case and the digits-only barcode form accepted), locked for share. */
export async function lockPieceByTag(tx: Tx, ctx: OperationCtx, tagNo: string): Promise<PieceRow> {
  const { rows } = await tx.client.query<PieceRow>(
    `select id, tag_no, status from pieces where shop_id = $1 and tag_no = $2 for share`,
    [ctx.shop.shopId, scannedTagNumber(tagNo)],
  );
  if (!rows[0]) throw new NotFoundError('Piece', tagNo);
  return rows[0];
}

/**
 * Two pieces by their tags, locked for share in tag order (as stockOut locks them), so a swap and a
 * sale that touch the same two pieces cannot wait on each other.
 */
export async function lockPiecesByTags(tx: Tx, ctx: OperationCtx, tagNos: readonly string[]): Promise<Map<string, PieceRow>> {
  const wanted = tagNos.map((t) => scannedTagNumber(t));
  const { rows } = await tx.client.query<PieceRow>(
    `select id, tag_no, status from pieces where shop_id = $1 and tag_no = any($2::text[]) order by tag_no for share`,
    [ctx.shop.shopId, wanted],
  );
  const byTag = new Map(rows.map((r) => [r.tag_no, r]));
  const out = new Map<string, PieceRow>();
  for (const [i, tag] of tagNos.entries()) {
    const found = byTag.get(wanted[i]);
    if (!found) throw new NotFoundError('Piece', tag);
    out.set(tag, found);
  }
  return out;
}

/** The set a piece is in, if any. */
export async function setOfPiece(tx: Tx, ctx: OperationCtx, pieceId: string): Promise<{ code: string; set_id: string } | undefined> {
  const { rows } = await tx.client.query<{ code: string; set_id: string }>(
    `select s.code, sp.set_id from piece_set_pieces sp
       join piece_sets s on s.shop_id = sp.shop_id and s.id = sp.set_id
      where sp.shop_id = $1 and sp.piece_id = $2`,
    [ctx.shop.shopId, pieceId],
  );
  return rows[0];
}

/** Tell open screens a set changed: one `set.changed` event whose entity is the set. The tags the change touched go in the internal payload. */
export async function emitSetChanged(
  tx: Tx,
  ctx: OperationCtx,
  code: string,
  version: number,
  tags: readonly string[],
): Promise<void> {
  await emitLiveEvent(tx, ctx.shop, 'set.changed', { entityId: code, entityVersion: version, at: ctx.at, payload: { tags: [...tags] } });
}

/**
 * Raise the set's version (the database does it on any update) and tell open screens. The web
 * refetches the sets and every open piece read, so a drawer shows its set at once.
 */
export async function touchSet(tx: Tx, ctx: OperationCtx, set: Pick<SetRow, 'id' | 'code'>, tags: readonly string[]): Promise<number> {
  const { rows } = await tx.client.query<{ version: number }>(
    `update piece_sets set name = name where shop_id = $1 and id = $2 returning version`,
    [ctx.shop.shopId, set.id],
  );
  const version = rows[0].version;
  await emitSetChanged(tx, ctx, set.code, version, tags);
  return version;
}
