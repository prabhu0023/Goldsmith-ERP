/**
 * Raise a Problem (EP-20-S8, EP-24-S3 to S7): the one stop-the-line operation for a parcel, a job
 * or a piece. The problem (PR-NNN, open) is stored and the target frozen in one transaction with
 * the audit entry, and the live event is recorded in the outbox (published after commit).
 *
 *   * parcel: status stopped, the first stop time kept; pieces untouched (S3). A released parcel
 *     is refused. `parcel.stopped` carries `{ reason: 'raised', problemId }` (owner notice, S11).
 *   * job: stopped (EP-20-S8); a cancelled or handed-over job is refused; another karigar's job
 *     answers not_found (S6).
 *   * piece: EP-22's updatePieceState moves it to stopped and keeps the state it had (S4); a second
 *     problem on a stopped piece changes no piece field and emits `problem.raised` itself. Either
 *     way the event carries `{ problemId }`. A billed or scrapped piece is refused (S7).
 *
 * A karigar raises only on their own job: a parcel or piece is forbidden before anything is read.
 * Every branch locks the target first, then takes the code, so a raise and a transition in flight
 * serialise on the target row (S14). Clearing is the owner's (clearProblem).
 */
import {
  type contract,
  DomainError,
  JOB_MESSAGES,
  MATCH_MESSAGES,
  MIN_PROBLEM_TEXT,
  PROBLEM_MESSAGES,
  type ProblemTargetKind,
} from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { updateVersioned } from '../db/versioned.js';
import { emitJobChanged } from '../karigar-jobs/job-store.js';
import { loadJobInScope } from '../karigar-jobs/job-transitions.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { lockParcel } from '../parcels/parcel-store.js';
import { lockPiece } from '../parcels/tag-write.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
import { updatePieceState } from '../stock/index.js';
import { insertProblem } from './problem-store.js';
const problemCode = (tx: Tx, ctx: OperationCtx) => nextCode(tx.client, ctx.shop, { table: 'problems', prefix: 'PR' });
export const raiseProblem: Handler<typeof contract.raiseProblem> = async (tx, ctx, input) => {
  const text = input.text.trim();
  if (text.length < MIN_PROBLEM_TEXT) throw new ValidationError('text', PROBLEM_MESSAGES.sayWhatIsWrong);
  if (ctx.by.role === 'karigar' && input.targetKind !== 'job') throw new ForbiddenError(PROBLEM_MESSAGES.karigarOwnJobOnly);
  const raise = RAISE[input.targetKind];
  return { ok: true, id: await raise(tx, ctx, input.targetId, text) };
};
type Raise = (tx: Tx, ctx: OperationCtx, targetId: string, text: string) => Promise<string>;
const raiseOnParcel: Raise = async (tx, ctx, targetId, text) => {
  const parcel = await lockParcel(tx, ctx, targetId);
  if (parcel.status === 'released') throw new DomainError(MATCH_MESSAGES.alreadyReleased);
  const code = await problemCode(tx, ctx);
  await insertProblem(tx, ctx, { code, kind: 'parcel', targetUuid: parcel.id, text });
  let version = parcel.version;
  if (parcel.status === 'open') {
    const { rows } = await tx.client.query<{ version: number }>(
      `update parcels set status = 'stopped', stopped_at = coalesce(stopped_at, $3)
        where shop_id = $1 and id = $2 returning version`,
      [ctx.shop.shopId, parcel.id, ctx.at],
    );
    version = rows[0].version;
  }
  await auditChange(tx, ctx, {
    kind: 'problem_raised',
    entityId: code,
    ref: parcel.code,
    summary: `Problem ${code} raised on parcel ${parcel.code}`,
    before: { status: parcel.status },
    after: { status: 'stopped', targetKind: 'parcel', targetId: parcel.code, text },
  });
  await emitLiveEvent(tx, ctx.shop, 'parcel.stopped', {
    entityId: parcel.code,
    entityVersion: version,
    at: ctx.at,
    parcelId: parcel.code,
    payload: { reason: 'raised', problemId: code },
  });
  return code;
};
const raiseOnJob: Raise = async (tx, ctx, targetId, text) => {
  const job = await loadJobInScope(tx, ctx, targetId);
  if (job.cancelled_at !== null) throw new DomainError(JOB_MESSAGES.cancelled);
  if (job.status === 'handed_over') throw new DomainError(JOB_MESSAGES.handedOver);
  const code = await problemCode(tx, ctx);
  await insertProblem(tx, ctx, { code, kind: 'job', targetUuid: job.id, text });
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'karigar_jobs',
    id: job.id,
    expectedVersion: job.version,
    set: { stopped: true },
  });
  await auditChange(tx, ctx, {
    kind: 'problem_raised',
    entityId: code,
    ref: job.code,
    summary: `Problem ${code} raised on job ${job.code}`,
    before: { stopped: job.stopped },
    after: { targetKind: 'job', targetId: job.code, text, stopped: true },
  });
  await emitJobChanged(tx, ctx, {
    code: job.code,
    karigarId: job.karigar_id,
    version: updated.version,
    status: job.status,
    payload: { reason: 'stopped', problemId: code },
  });
  return code;
};
const raiseOnPiece: Raise = async (tx, ctx, targetId, text) => {
  const piece = await lockPiece(tx, ctx, targetId);
  if (piece === null) throw new NotFoundError('Piece', targetId);
  if (piece.status === 'billed' || piece.status === 'scrapped') throw new DomainError(PROBLEM_MESSAGES.closedPiece);
  const code = await problemCode(tx, ctx);
  await insertProblem(tx, ctx, { code, kind: 'piece', targetUuid: piece.id, text });
  const { rows } = await tx.client.query<{ prev_status: string | null }>('select prev_status from pieces where shop_id = $1 and id = $2', [
    ctx.shop.shopId,
    piece.id,
  ]);
  const prevStatus = rows[0].prev_status;
  if (piece.status !== 'stopped') {
    await updatePieceState(tx, ctx, {
      tagNos: [piece.tag_no],
      to: 'stopped',
      reason: text,
      operation: 'problem_raised',
      problemPayload: { problemId: code },
    });
  } else {
    await emitLiveEvent(tx, ctx.shop, 'problem.raised', {
      entityId: piece.tag_no,
      entityVersion: piece.version,
      at: ctx.at,
      payload: { problemId: code },
    });
  }
  await auditChange(tx, ctx, {
    kind: 'problem_raised',
    entityId: code,
    ref: piece.tag_no,
    summary: `Problem ${code} raised on piece ${piece.tag_no}`,
    before: { status: piece.status, prevStatus },
    after: {
      status: 'stopped',
      prevStatus: piece.status === 'stopped' ? prevStatus : piece.status,
      targetKind: 'piece',
      targetId: piece.tag_no,
      text,
    },
  });
  return code;
};
const RAISE: Record<ProblemTargetKind, Raise> = { parcel: raiseOnParcel, job: raiseOnJob, piece: raiseOnPiece };
