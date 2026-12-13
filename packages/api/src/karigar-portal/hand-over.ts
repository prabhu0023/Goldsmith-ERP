/**
 * Hand Over (EP-20-S6): a ready job goes to the showroom in a new parcel (BATCH-YYYY-NNN, stage 1,
 * open, verdict incomplete, no weighings), in one transaction with the job's move to handed_over,
 * the audit entries and the staff live event. A karigar hands over only their own job (another
 * karigar's answers not_found); staff and the owner may hand over for the karigar (user answer 3),
 * and the audit actor is whoever pressed. A create: the router's Idempotency-Key makes a repeat
 * answer the same parcel code.
 *
 * After a send-back (EP-20-S7) the job goes back in the same parcel, whether it is still on_bench
 * or the karigar marked it ready again first: its weighings, QC
 * ticks, item list and draft pieces are deleted and the parcel is reset to stage 1, open, incomplete, in the
 * same transaction. A parcel with a piece past draft, or a draft piece another record points at,
 * is refused and nothing changes.
 */
import { assertHandOver, type contract, DomainError, JOB_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { updateVersioned } from '../db/versioned.js';
import { handOverJob, jobParcelResolution } from '../karigar-jobs/hand-over-job.js';
import { assertJobVersion, type LockedJob } from '../karigar-jobs/job-store.js';
import { loadJobInScope } from '../karigar-jobs/job-transitions.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';

/**
 * Records other than the parcel's own QC ticks and photo attachments that may point at a piece.
 * A draft piece named in any of them is not cleared (the reset deletes nothing else).
 */
const PIECE_REFERENCES = [
  'select piece_id from problems where shop_id = $1 and piece_id = any($2)',
  'select piece_id from piece_edits where shop_id = $1 and piece_id = any($2)',
  'select piece_id from scrap_requests where shop_id = $1 and piece_id = any($2)',
  'select piece_id from stock_out_pieces where shop_id = $1 and piece_id = any($2)',
  'select piece_id from broadcast_pieces where shop_id = $1 and piece_id = any($2)',
  'select route_piece_id from lead_items where shop_id = $1 and route_piece_id = any($2)',
  'select recheck_piece_id from parcels where shop_id = $1 and recheck_piece_id = any($2) and id <> $3',
  'select h.id from customer_history h join pieces p on p.shop_id = h.shop_id and p.tag_no = h.tag_no where h.shop_id = $1 and p.id = any($2)',
];

/** The sent-back parcel, put back to weighing (EP-20-S7); answers the parcel code and version. */
async function resetSentBackParcel(tx: Tx, ctx: OperationCtx, job: LockedJob): Promise<{ code: string; version: number }> {
  const { rows } = await tx.client.query<{ id: string; code: string; stage: number; verdict: string; version: number }>(
    'select id, code, stage, verdict, version from parcels where shop_id = $1 and id = $2 for update',
    [ctx.shop.shopId, job.parcel_id],
  );
  const parcel = rows[0];
  if (!parcel) throw new Error(`Job ${job.code} names a parcel that does not exist`);
  const pieces = await tx.client.query<{ id: string; tag_no: string; status: string }>(
    'select id, tag_no, status from pieces where shop_id = $1 and parcel_id = $2 order by tag_no for update',
    [ctx.shop.shopId, parcel.id],
  );
  if (pieces.rows.some((p) => p.status !== 'draft')) throw new DomainError(JOB_MESSAGES.parcelHasTaggedPieces);
  const pieceIds = pieces.rows.map((p) => p.id);
  if (pieceIds.length > 0) {
    for (const sql of PIECE_REFERENCES) {
      const params = sql.includes('$3') ? [ctx.shop.shopId, pieceIds, parcel.id] : [ctx.shop.shopId, pieceIds];
      if ((await tx.client.query(`${sql} limit 1`, params)).rows.length > 0) throw new DomainError(JOB_MESSAGES.parcelHasTaggedPieces);
    }
  }
  const weighings = await tx.client.query('delete from parcel_weighings where shop_id = $1 and parcel_id = $2', [ctx.shop.shopId, parcel.id]);
  await tx.client.query('delete from parcel_qc_ticks where shop_id = $1 and parcel_id = $2', [ctx.shop.shopId, parcel.id]);
  // The next arrival records the item list again from position 0.
  await tx.client.query('delete from parcel_manifest_rows where shop_id = $1 and parcel_id = $2', [ctx.shop.shopId, parcel.id]);
  // The job still names the sent-back parcel and handOverJob checks that resolution, so the job
  // moves before the parcel is reset.
  await handOverJob(tx, ctx, { jobCode: job.code, parcelCode: parcel.code });
  const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
    table: 'parcels',
    id: parcel.id,
    expectedVersion: parcel.version,
    set: {
      stage: 1,
      status: 'open',
      resolution: null,
      recheck_piece_id: null,
      verdict: 'incomplete',
      gap_net_units: null,
      // The EP-23 verdict snapshot: with evaluated_at null, readParcelVerdict works it out again.
      gap_gross_units: null,
      gap_stone_units: null,
      worst_gap_units: null,
      ceiling_half_steps: null,
      ceiling_line: null,
      weighing_count: null,
      expected_count: null,
      tagged_count: null,
      evaluated_at: null,
      loss_units: null,
      // A re-weighed parcel starts without the old tag weight (EP-21-S15).
      tag_weight_units: null,
      tag_weight_scale_id: null,
      tag_weighed_by: null,
      tag_weighed_by_name: null,
      tag_weighed_at: null,
      stopped_at: null,
      arrived_at: ctx.at,
    },
  });
  if (pieceIds.length > 0) {
    await tx.client.query('delete from attachments where shop_id = $1 and piece_id = any($2)', [ctx.shop.shopId, pieceIds]);
    // The first tags' state history goes with them (FU-EP23-09): a stopped then sent-back parcel's
    // pieces moved draft → with_owner → draft (EP-23). Their piece_state_changed entries stay.
    await tx.client.query('delete from piece_state_transitions where shop_id = $1 and piece_id = any($2)', [ctx.shop.shopId, pieceIds]);
    await tx.client.query('delete from pieces where shop_id = $1 and id = any($2)', [ctx.shop.shopId, pieceIds]);
  }
  await auditChange(tx, ctx, {
    kind: 'parcel_reset_after_send_back',
    entityId: parcel.code,
    ref: job.code,
    summary: `Parcel ${parcel.code} reset to weighing after send-back of job ${job.code}`,
    before: { stage: parcel.stage, verdict: parcel.verdict, weighings: weighings.rowCount ?? 0, draftTags: pieces.rows.map((p) => p.tag_no) },
    after: { stage: 1, verdict: 'incomplete', weighings: 0, draftTags: [] },
  });
  return { code: parcel.code, version: updated.version };
}
export const handOver: Handler<typeof contract.handOver> = async (tx, ctx, input) => {
  const job = await loadJobInScope(tx, ctx, input.jobId);
  assertJobVersion(job, input.version);
  const path = assertHandOver(
    { status: job.status, stopped: job.stopped, cancelledAt: job.cancelled_at },
    await jobParcelResolution(tx, ctx, job.parcel_id),
  );
  if (path === 'reset') {
    const parcel = await resetSentBackParcel(tx, ctx, job);
    await emitLiveEvent(tx, ctx.shop, 'parcel.handed_over', { entityId: parcel.code, entityVersion: parcel.version, at: ctx.at });
    return { ok: true, id: parcel.code };
  }
  const code = await nextCode(tx.client, ctx.shop, { table: 'parcels', prefix: `BATCH-${ctx.at.getUTCFullYear()}` });
  await insertScoped(tx.client, ctx.shop, 'parcels', { code, karigar_id: job.karigar_id, job_id: job.id, arrived_at: ctx.at });
  await handOverJob(tx, ctx, { jobCode: job.code, parcelCode: code });
  await auditChange(tx, ctx, {
    kind: 'parcel_created',
    entityId: code,
    ref: job.code,
    summary: `Parcel ${code} made for job ${job.code}`,
    before: null,
    after: { stage: 1, status: 'open', verdict: 'incomplete', jobId: job.code },
  });
  await emitLiveEvent(tx, ctx.shop, 'parcel.handed_over', { entityId: code, entityVersion: 1, at: ctx.at });
  return { ok: true, id: code };
};
