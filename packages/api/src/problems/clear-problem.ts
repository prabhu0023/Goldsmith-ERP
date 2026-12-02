/**
 * Clear a Problem (EP-24-S9, S10, S12, S13): owner only (the permission list). The problem is
 * marked cleared with who and when, in one transaction with its audit entry and live event.
 *
 * Lock order: the target row first (parcel, job or piece), then the problem row. A raise takes the
 * target lock too, so raises and clears on one target serialise, and two clears of one problem
 * give one clear and one no-op. A problem already cleared changes nothing: no audit entry, no
 * event, success (S9 AC4).
 *
 * The target goes back only when no other problem stays open on it (S10), counted under its lock:
 *   * piece: EP-22's updatePieceState back to `prev_status` (operation problem_cleared), which
 *     emits `problem.cleared` with `{ problemId, openProblems }`; while others stay open, that
 *     event is emitted here and the piece stays stopped. A piece of a parcel locks the parcel
 *     first (the parcel operations' order). A piece stopped with the owner whose parcel reopened
 *     meanwhile (an owner re-check) skipped the reopen's move, so it then follows it to draft
 *     (operation parcel_reopen), or the parcel's release would leave it out of stock.
 *   * job: `stopped` false; `karigar_job.status_changed` with `{ reason: 'cleared', problemId,
 *     openProblems }` either way (no notice is sent for it).
 *   * parcel: re-evaluated (EP-23). A mismatch, or a parcel sent back, stays stopped; otherwise it
 *     reopens, as the owner's re-check reopens it. `parcel.problem_cleared` carries the status.
 */
import type { contract, ParcelStatus, PieceState, ProblemTargetKind } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import { updateVersioned } from '../db/versioned.js';
import { emitJobChanged, loadJobForUpdate } from '../karigar-jobs/job-store.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { moveParcelPieces } from '../parcels/move-parcel-pieces.js';
import { type LockedParcel, lockParcel } from '../parcels/parcel-store.js';
import { evaluateLocked, writeSnapshot } from '../parcels/parcel-verdict.js';
import { lockPiece } from '../parcels/tag-write.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
import { updatePieceState } from '../stock/index.js';
import { countOpenProblems, lockProblem, markCleared, type ProblemRow, raisedByLine } from './problem-store.js';
interface Target {
  kind: ProblemTargetKind;
  /** The parcel code, job code or tag number. */
  id: string;
}
export const clearProblem: Handler<typeof contract.clearProblem> = async (tx, ctx, input) => {
  const code = input.problemId;
  const target = await targetOf(tx, ctx, code);
  if (target === null) throw new NotFoundError('Problem', code);
  await CLEAR[target.kind](tx, ctx, code, target.id);
  return { ok: true };
};
/** The problem's target by code (read without a lock: a problem never changes target). */
async function targetOf(tx: Tx, ctx: OperationCtx, code: string): Promise<Target | null> {
  const { rows } = await tx.client.query<{ kind: ProblemTargetKind; id: string }>(
    `select p.target_kind as kind, coalesce(pa.code, j.code, pi.tag_no) as id
       from problems p
       left join parcels pa on pa.shop_id = p.shop_id and pa.id = p.parcel_id
       left join karigar_jobs j on j.shop_id = p.shop_id and j.id = p.job_id
       left join pieces pi on pi.shop_id = p.shop_id and pi.id = p.piece_id
      where p.shop_id = $1 and p.code = $2`,
    [ctx.shop.shopId, code],
  );
  return rows[0] ?? null;
}
/**
 * With the target locked: lock the problem and mark it cleared; returns the problem and the open
 * problems left on the target, or null (after auditNoChange) when it was already cleared.
 */
async function clearLocked(
  tx: Tx,
  ctx: OperationCtx,
  code: string,
  kind: ProblemTargetKind,
  targetUuid: string,
): Promise<{ problem: ProblemRow; remaining: number } | null> {
  const problem = await lockProblem(tx, ctx, code);
  if (problem === null) throw new NotFoundError('Problem', code);
  if (problem.status === 'cleared') {
    auditNoChange(tx.client);
    return null;
  }
  await markCleared(tx, ctx, problem.id);
  return { problem, remaining: await countOpenProblems(tx, ctx, kind, targetUuid) };
}
function auditClear(
  tx: Tx,
  ctx: OperationCtx,
  problem: ProblemRow,
  targetId: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  remaining: number,
) {
  return auditChange(tx, ctx, {
    kind: 'problem_cleared',
    entityId: problem.code,
    ref: targetId,
    summary: `Problem ${problem.code} on ${targetId} cleared`,
    reason: raisedByLine(problem),
    before: { problem: 'open', ...before },
    after: { problem: 'cleared', ...after, openProblems: remaining },
  });
}
type Clear = (tx: Tx, ctx: OperationCtx, code: string, targetId: string) => Promise<void>;
const clearOnParcel: Clear = async (tx, ctx, code, targetId) => {
  const parcel = await lockParcel(tx, ctx, targetId);
  const cleared = await clearLocked(tx, ctx, code, 'parcel', parcel.id);
  if (cleared === null) return;
  const { problem, remaining } = cleared;
  let status: ParcelStatus = parcel.status;
  let version = parcel.version;
  if (remaining === 0 && parcel.status === 'stopped') {
    const result = await evaluateLocked(tx, ctx, parcel);
    if (result.evaluation.verdict === 'mismatch' || parcel.resolution === 'sent_back') {
      version = await writeSnapshot(tx, ctx, parcel.id, result);
    } else {
      version = await writeSnapshot(tx, ctx, parcel.id, result, { status: 'open' });
      await moveParcelPieces(tx, ctx, { parcel, from: ['with_owner'], to: 'draft', operation: 'parcel_reopen' });
      status = 'open';
    }
  }
  await auditClear(tx, ctx, problem, parcel.code, { status: parcel.status }, { status }, remaining);
  await emitLiveEvent(tx, ctx.shop, 'parcel.problem_cleared', {
    entityId: parcel.code,
    entityVersion: version,
    at: ctx.at,
    payload: { problemId: problem.code, openProblems: remaining, status },
  });
};
const clearOnJob: Clear = async (tx, ctx, code, targetId) => {
  const job = await loadJobForUpdate(tx, ctx.shop, targetId);
  const cleared = await clearLocked(tx, ctx, code, 'job', job.id);
  if (cleared === null) return;
  const { problem, remaining } = cleared;
  let version = job.version;
  const unstop = remaining === 0 && job.stopped;
  if (unstop) {
    version = (
      await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
        table: 'karigar_jobs',
        id: job.id,
        expectedVersion: job.version,
        set: { stopped: false },
      })
    ).version;
  }
  await auditClear(tx, ctx, problem, job.code, { stopped: job.stopped }, { stopped: unstop ? false : job.stopped }, remaining);
  await emitJobChanged(tx, ctx, {
    code: job.code,
    karigarId: job.karigar_id,
    version,
    status: job.status,
    payload: { reason: 'cleared', problemId: problem.code, openProblems: remaining },
  });
};
const clearOnPiece: Clear = async (tx, ctx, code, targetId) => {
  const parcel = await lockParcelOfPiece(tx, ctx, targetId);
  const piece = await lockPiece(tx, ctx, targetId);
  if (piece === null) throw new NotFoundError('Piece', targetId);
  const cleared = await clearLocked(tx, ctx, code, 'piece', piece.id);
  if (cleared === null) return;
  const { problem, remaining } = cleared;
  const { rows } = await tx.client.query<{ prev_status: PieceState | null }>('select prev_status from pieces where shop_id = $1 and id = $2', [
    ctx.shop.shopId,
    piece.id,
  ]);
  const prevStatus = rows[0].prev_status;
  const before = { status: piece.status, prevStatus };
  const payload = { problemId: problem.code, openProblems: remaining };
  if (remaining === 0 && piece.status === 'stopped' && prevStatus !== null) {
    await updatePieceState(tx, ctx, {
      tagNos: [piece.tag_no],
      to: prevStatus,
      reason: raisedByLine(problem),
      operation: 'problem_cleared',
      problemPayload: payload,
    });
    let status = prevStatus;
    if (parcel?.status === 'open' && prevStatus === 'with_owner') {
      await moveParcelPieces(tx, ctx, { parcel, from: ['with_owner'], to: 'draft', operation: 'parcel_reopen', onlyPieceId: piece.id });
      status = 'draft';
    }
    await auditClear(tx, ctx, problem, piece.tag_no, before, { status, prevStatus: null }, remaining);
    return;
  }
  await auditClear(tx, ctx, problem, piece.tag_no, before, before, remaining);
  await emitLiveEvent(tx, ctx.shop, 'problem.cleared', {
    entityId: piece.tag_no,
    entityVersion: piece.version,
    at: ctx.at,
    payload,
  });
};
/** The parcel holding this tag, locked `for update`; null for a piece with no parcel (or no such tag). */
async function lockParcelOfPiece(tx: Tx, ctx: OperationCtx, tagNo: string): Promise<LockedParcel | null> {
  const { rows } = await tx.client.query<{ code: string }>(
    `select pa.code from pieces pi join parcels pa on pa.shop_id = pi.shop_id and pa.id = pi.parcel_id
      where pi.shop_id = $1 and pi.tag_no = $2`,
    [ctx.shop.shopId, tagNo],
  );
  return rows[0] ? lockParcel(tx, ctx, rows[0].code) : null;
}
const CLEAR: Record<ProblemTargetKind, Clear> = { parcel: clearOnParcel, job: clearOnJob, piece: clearOnPiece };
