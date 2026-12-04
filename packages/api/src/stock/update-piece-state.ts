/**
 * Update Piece state (EP-22-S2, S6, S8, S11): the one module that writes `pieces.status`. Other
 * epics' operations (release EP-23, stop and clear EP-24, sale EP-26, scrap EP-27) call it inside
 * their own transaction, after their own role check; no browser operation names a status.
 *
 * For one call, in the caller's transaction:
 *   1. lock the pieces `for update`, in tag order (so two calls on overlapping pieces cannot
 *      deadlock);
 *   2. check the shared transition table for every piece before its version, so a sale that
 *      reaches the lock after another sale is "already taken", not a conflict (S6 AC5); then the
 *      version the caller read, when given (EP-02-S14 conflict, S2 AC4);
 *   3. set the state fields: in_stock_at on entering in_stock only when it has none (a cleared
 *      problem keeps the old one, S8 AC4); sold_at and stock_out_id on entering billed;
 *      prev_status on entering stopped, cleared on leaving it;
 *   4. insert one piece_state_transitions row and one piece_state_changed audit entry per piece;
 *   5. void the piece's open edit proposals when it enters billed (`sold`) or scrapped (EP-25-S11,
 *      decision A4: a piece with an open proposal stays sellable), audited `edit_voided`; callers
 *      moving pieces there declare that kind;
 *   6. record the live events in the outbox (published after commit): piece.billed, piece.scrapped,
 *      problem.raised, problem.cleared per piece, and parcel.released once per parcel whose pieces
 *      enter in_stock from draft or with_owner. A piece with no parcel releases no parcel event.
 * Any refusal throws before a write; a failure after one rolls the whole call back with the caller.
 */
import { checkPieceTransition, DomainError, PIECE_STATE_WORDS, type PieceState } from '@goldsmith/shared';
import { type AuditActor, appendAudit } from '../audit/audit-writer.js';
import { maskContactsInText } from '../auth/mask.js';
import { StaleWriteError } from '../db/versioned.js';
import { dropPieceFromUnsentBroadcasts } from '../broadcast/drop-sold-pieces.js';
import { voidOpenEdits } from '../edits/void-open-edits.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';

export interface PieceStateChange {
  /** The pieces by tag number (TAG-8841); at least one, each once. */
  tagNos: readonly string[];
  to: PieceState;
  /** The version the caller read, per tag; a tag left out is not version-checked. */
  expectedVersions?: Readonly<Record<string, number>>;
  /** Why, as the person typed it (a problem, a scrap, a clear). */
  reason?: string | null;
  /** The calling operation, a-z and _ (e.g. parcel_release, stock_out); stored on the row and the entry. */
  operation: string;
  /** The stock_outs row (uuid) a billing belongs to. */
  stockOutId?: string | null;
  /** Defaults to the session user; the scheduler passes its System actor (EP-06-S6). */
  actor?: AuditActor;
  /** Outbox payload of the problem.raised and problem.cleared events (EP-24: `{ problemId, openProblems }`). */
  problemPayload?: Record<string, unknown>;
}

interface LockedPiece {
  id: string;
  tag_no: string;
  status: PieceState;
  prev_status: PieceState | null;
  version: number;
  in_stock_at: Date | null;
  sold_at: Date | null;
  stock_out_id: string | null;
  parcel_id: string | null;
}

const OPERATION_NAME = /^[a-z_]+$/;

/** Move the pieces to `change.to`; returns each tag's new version. */
export async function updatePieceState(tx: Tx, ctx: OperationCtx, change: PieceStateChange): Promise<Record<string, number>> {
  const { to, operation } = change;
  if (!OPERATION_NAME.test(operation)) throw new Error(`Operation name ${JSON.stringify(operation)} must use a-z and _ only`);
  const tags = [...new Set(change.tagNos)].sort();
  if (tags.length === 0 || tags.length !== change.tagNos.length) throw new Error('updatePieceState needs distinct tag numbers');
  const shopId = ctx.shop.shopId;
  const actor: AuditActor = change.actor ?? { kind: 'user', ...ctx.by };
  const reason = change.reason ? change.reason : null;

  const { rows: locked } = await tx.client.query<LockedPiece>(
    `select id, tag_no, status, prev_status, version, in_stock_at, sold_at, stock_out_id, parcel_id
       from pieces where shop_id = $1 and tag_no = any($2::text[])
      order by tag_no for update`,
    [shopId, tags],
  );
  const byTag = new Map(locked.map((p) => [p.tag_no, p]));
  for (const tag of tags) {
    const piece = byTag.get(tag);
    if (!piece) throw new NotFoundError('Piece', tag);
    const refusal = checkPieceTransition(tag, piece.status, piece.prev_status, to);
    if (refusal) throw new DomainError(refusal);
    const expected = change.expectedVersions?.[tag];
    if (expected !== undefined && expected !== piece.version) throw new StaleWriteError('Piece', tag, expected);
  }

  const stockOutId = to === 'billed' ? (change.stockOutId ?? null) : null;
  const stockOutCode = stockOutId === null ? null : await stockOutCodeOf(tx, shopId, stockOutId);
  const versions: Record<string, number> = {};
  const released = new Set<string>();
  for (const tag of tags) {
    const piece = byTag.get(tag) as LockedPiece;
    const from = piece.status;
    const prevAfter = to === 'stopped' ? from : null;
    const { rows } = await tx.client.query<{ version: number }>(
      `update pieces set status = $3, prev_status = $4, in_stock_at = $5, sold_at = $6, stock_out_id = $7
        where shop_id = $1 and id = $2 returning version`,
      [
        shopId,
        piece.id,
        to,
        prevAfter,
        to === 'in_stock' && piece.in_stock_at === null ? ctx.at : piece.in_stock_at,
        to === 'billed' ? ctx.at : piece.sold_at,
        to === 'billed' ? stockOutId : piece.stock_out_id,
      ],
    );
    versions[tag] = rows[0].version;
    await tx.client.query(
      `insert into piece_state_transitions
         (shop_id, piece_id, from_status, to_status, prev_status, actor_user_id, actor_name, at, reason, operation, stock_out_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        shopId,
        piece.id,
        from,
        to,
        prevAfter ?? (from === 'stopped' ? piece.prev_status : null),
        actor.kind === 'user' ? actor.id : null,
        actor.kind === 'user' || actor.kind === 'system' ? actor.name : 'Setup',
        ctx.at,
        reason === null ? null : maskContactsInText(reason),
        operation,
        stockOutId,
      ],
    );
    await appendAudit(tx.client, {
      shopId,
      at: ctx.at,
      actor,
      kind: 'piece_state_changed',
      entityType: 'piece',
      entityId: tag,
      summary: `${tag} ${PIECE_STATE_WORDS[from]} → ${PIECE_STATE_WORDS[to]} (${operation})`,
      detail: JSON.stringify({ operation }),
      reason,
      ref: stockOutCode,
      before: { status: from, prevStatus: piece.prev_status },
      after: { status: to, prevStatus: prevAfter, ...(to === 'billed' ? { stockOutId: stockOutCode } : {}) },
    });
    if (to === 'in_stock' && (from === 'draft' || from === 'with_owner') && piece.parcel_id !== null) released.add(piece.parcel_id);
  }

  if (to === 'billed' || to === 'scrapped') {
    for (const tag of tags) {
      const piece = byTag.get(tag) as LockedPiece;
      await voidOpenEdits(tx, ctx, { pieceId: piece.id, tagNo: tag, reason: to === 'billed' ? 'sold' : 'scrapped', actor });
      // A sold or scrapped piece leaves every unsent broadcast and showcase with the sale (EP-34-S8).
      await dropPieceFromUnsentBroadcasts(tx, ctx, piece.id);
    }
  }
  const base = (tag: string) => ({ entityId: tag, entityVersion: versions[tag], at: ctx.at });
  for (const tag of tags) {
    const from = (byTag.get(tag) as LockedPiece).status;
    if (to === 'billed') {
      await emitLiveEvent(tx, ctx.shop, 'piece.billed', { ...base(tag), actorUserId: actor.kind === 'user' ? actor.id : ctx.by.id });
    } else if (to === 'scrapped') {
      await emitLiveEvent(tx, ctx.shop, 'piece.scrapped', base(tag));
    } else if (to === 'stopped') {
      await emitLiveEvent(tx, ctx.shop, 'problem.raised', { ...base(tag), payload: change.problemPayload });
    } else if (from === 'stopped') {
      await emitLiveEvent(tx, ctx.shop, 'problem.cleared', { ...base(tag), payload: change.problemPayload });
    }
  }
  if (released.size > 0) {
    const { rows: parcels } = await tx.client.query<{ code: string; version: number }>(
      'select code, version from parcels where shop_id = $1 and id = any($2::uuid[]) order by code',
      [shopId, [...released]],
    );
    for (const parcel of parcels) {
      await emitLiveEvent(tx, ctx.shop, 'parcel.released', { entityId: parcel.code, entityVersion: parcel.version, at: ctx.at });
    }
  }
  return versions;
}

async function stockOutCodeOf(tx: Tx, shopId: string, stockOutId: string): Promise<string> {
  const { rows } = await tx.client.query<{ code: string }>('select code from stock_outs where shop_id = $1 and id = $2', [
    shopId,
    stockOutId,
  ]);
  if (!rows[0]) throw new NotFoundError('Stock-out', stockOutId);
  return rows[0].code;
}
