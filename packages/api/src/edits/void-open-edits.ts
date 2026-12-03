/**
 * Void open edits on a piece (EP-25-S11, decision A4: the piece stays sellable while a proposal
 * is open). Internal; no browser calls it. Update Piece state calls it in the caller's
 * transaction, after it has locked the piece and moved it to `billed` (reason `sold`) or
 * `scrapped`: every `proposed` or `token_sent` proposal on the piece becomes `void` with the
 * reason and the server time, its unused token is marked used (`voided`), and each writes one
 * `edit_voided` entry with the seller or scrapper as actor and an "Edit proposed / token sent"
 * event with status void. A piece with no open proposal changes nothing and writes nothing. A
 * rollback of the caller keeps the proposals open.
 */
import type { AuditActor } from '../audit/audit-writer.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { burnOpenTokens, lockOpenEditsOfPiece, writeEditAudit } from './edit-store.js';
export interface VoidOpenEdits {
  pieceId: string;
  tagNo: string;
  reason: 'sold' | 'scrapped';
  /** Who sold or scrapped the piece. */
  actor: AuditActor;
}
/** Returns how many proposals were voided. */
export async function voidOpenEdits(tx: Tx, ctx: OperationCtx, change: VoidOpenEdits): Promise<number> {
  const open = await lockOpenEditsOfPiece(tx, ctx.shop, change.pieceId);
  if (open.length === 0) return 0;
  const { actor, reason, tagNo } = change;
  const decider = actor.kind === 'user' ? { id: actor.id, name: actor.name } : { id: null, name: actor.kind === 'system' ? actor.name : null };
  const { rows } = await tx.client.query<{ id: string; version: number }>(
    `update piece_edits set status = 'void', void_reason = $3, decided_at = $4, decided_by_id = $5, decided_by_name = $6
      where shop_id = $1 and id = any($2::uuid[]) returning id, version`,
    [ctx.shop.shopId, open.map((e) => e.id), reason, ctx.at, decider.id, decider.name],
  );
  const versions = new Map(rows.map((r) => [r.id, r.version]));
  await burnOpenTokens(
    tx,
    ctx.shop,
    open.map((e) => e.id),
    'voided',
    ctx.at,
  );
  for (const edit of open) {
    await writeEditAudit(tx, ctx, {
      kind: 'edit_voided',
      actor,
      code: edit.code,
      tagNo,
      summary: `Edit ${edit.code} on ${tagNo} void: piece ${reason}`,
      before: { status: edit.status },
      after: { status: 'void', voidReason: reason },
    });
    await emitLiveEvent(tx, ctx.shop, 'edit.proposed', {
      entityId: edit.code,
      entityVersion: versions.get(edit.id) ?? edit.version + 1,
      at: ctx.at,
      proposerUserId: edit.proposed_by_id,
      payload: { actorUserId: actor.kind === 'user' ? actor.id : null, status: 'void' },
    });
  }
  return open.length;
}
