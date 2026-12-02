/**
 * Release Parcel (EP-23-S4, S5, S6, S8, S12): staff or the owner put an exact or last-digit parcel
 * into stock. With the parcel row locked, the checks run in this order so each story sentence
 * comes out: already released; the verdict worked out again from the locked rows (a mismatch:
 * "The weights do not agree. Only the owner can clear this.", incomplete: "Tag every item on the
 * list first."); stopped; the version (conflict); every piece checked. Nothing in the request can
 * set the verdict.
 *
 * `finishRelease` is the release effects, shared with the owner's accept-loss (S8): the pieces go
 * `in_stock` through `moveParcelPieces` (one `piece_state_changed` each), the parcel is
 * `released` at stage 3 with the verdict snapshot (its `gap_net_units` and `released_at` are the
 * karigar's gap history, read by the scorecard and the recent-gaps panel), and the parcel's job is
 * settled (`settleJob`) and announced with "Karigar job status changed". A last-digit release also
 * writes `parcel_last_digit`; an exact one has no parcel-level entry (user answer A).
 */
import { type contract, DomainError, MATCH_MESSAGES, mgText, type PieceStatus, PROBLEM_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { emitJobChanged, loadJobForUpdate } from '../karigar-jobs/job-store.js';
import { settleJob } from '../karigar-jobs/settle-job.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
import { moveParcelPieces, type PieceMoveOperation } from './move-parcel-pieces.js';
import { assertEveryPieceChecked, assertParcelVersion, type LockedParcel, lockParcel } from './parcel-store.js';
import { evaluateLocked, type LockedEvaluation, writeSnapshot } from './parcel-verdict.js';
export interface Released {
  /** Tag numbers moved to in stock, in tag order. */
  pieces: string[];
  version: number;
}
/**
 * The release effects (S8), in the caller's transaction with the parcel locked: pieces in `from`
 * to in stock, the parcel released with the snapshot and `set` (accept-loss adds its columns),
 * then the job settled when the parcel has one. Any refusal rolls all of it back.
 */
export async function finishRelease(
  tx: Tx,
  ctx: OperationCtx,
  parcel: LockedParcel,
  result: LockedEvaluation,
  { from, operation, set = {} }: { from: readonly PieceStatus[]; operation: PieceMoveOperation; set?: Readonly<Record<string, unknown>> },
): Promise<Released> {
  // A stopped piece would be left behind in a released parcel (EP-24 FR-24-9): refuse first.
  const stopped = await tx.client.query(
    `select tag_no from pieces where shop_id = $1 and parcel_id = $2 and status = 'stopped' order by tag_no limit 1 for update`,
    [ctx.shop.shopId, parcel.id],
  );
  if ((stopped.rowCount ?? 0) > 0) throw new DomainError(PROBLEM_MESSAGES.stopped.piece);
  const pieces = await moveParcelPieces(tx, ctx, { parcel, from, to: 'in_stock', operation });
  const version = await writeSnapshot(tx, ctx, parcel.id, result, {
    status: 'released',
    set: { stage: 3, released_at: ctx.at, released_by: ctx.by.id, released_by_name: ctx.by.name, ...set },
  });
  if (parcel.job_id !== null) await settleParcelJob(tx, ctx, parcel.job_id);
  return { pieces, version };
}
/** Settle the parcel's job (one job per parcel, G14) and tell its screens; nothing is booked on the pool (G23). */
async function settleParcelJob(tx: Tx, ctx: OperationCtx, jobUuid: string): Promise<void> {
  const { rows } = await tx.client.query<{ code: string }>('select code from karigar_jobs where shop_id = $1 and id = $2', [
    ctx.shop.shopId,
    jobUuid,
  ]);
  const code = rows[0].code;
  await settleJob(tx, ctx, code);
  const job = await loadJobForUpdate(tx, ctx.shop, code);
  await emitJobChanged(tx, ctx, { code, karigarId: job.karigar_id, version: job.version, status: job.status });
}
/** The gap figures every parcel-level entry keeps; keys ending in G hold integer units of 0.0001 g. */
export function gapAuditValues({ evaluation: ev, ceiling }: LockedEvaluation): Record<string, unknown> {
  return {
    verdict: ev.verdict,
    grossGapG: ev.gap?.gross ?? null,
    stoneGapG: ev.gap?.stone ?? null,
    netGapG: ev.gap?.net ?? null,
    worstGapG: ev.worst,
    ceilingHalfSteps: ceiling.halfSteps,
  };
}
export const releaseParcel: Handler<typeof contract.releaseParcel> = async (tx, ctx, input) => {
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  if (parcel.status === 'released') throw new DomainError(MATCH_MESSAGES.alreadyReleased);
  const result = await evaluateLocked(tx, ctx, parcel);
  const { verdict } = result.evaluation;
  if (verdict === 'mismatch') throw new DomainError(MATCH_MESSAGES.weightsDisagree);
  if (verdict === 'incomplete') throw new DomainError(MATCH_MESSAGES.tagEveryItem);
  if (parcel.status === 'stopped') throw new DomainError(MATCH_MESSAGES.stopped);
  assertParcelVersion(parcel, input.version);
  await assertEveryPieceChecked(tx, ctx, parcel.id);
  const released = await finishRelease(tx, ctx, parcel, result, { from: ['draft'], operation: 'parcel_release' });
  if (verdict === 'last_digit') {
    await auditChange(tx, ctx, {
      kind: 'parcel_last_digit',
      entityId: parcel.code,
      ref: parcel.code,
      summary: `Parcel ${parcel.code} released within the scales' last digit, off by ${mgText(result.evaluation.worst ?? 0)}`,
      before: { status: 'open' },
      after: { status: 'released', ...gapAuditValues(result), pieces: released.pieces.length },
    });
  }
  return { ok: true, id: parcel.code };
};
