/**
 * Owner Send-back (EP-23-S9): the owner sends a stopped parcel back to the karigar. At the
 * parcel's version, with no raised problem open, the parcel stays `stopped` with `resolution`
 * `sent_back` and no re-check piece; its pieces held by the owner go back to `draft` (user answer
 * A: EP-20-S7's hand-over reset clears a parcel of draft pieces only, FU-EP23-07); the job, when
 * there is one, is `on_bench` again and its screens (the karigar's too, with no gap) are told.
 * The karigar's next hand-over resets the same parcel.
 */
import { type contract, DomainError, MATCH_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { updateVersioned } from '../db/versioned.js';
import { emitJobChanged } from '../karigar-jobs/job-store.js';
import type { Handler } from '../pipeline/registry.js';
import { moveParcelPieces } from './move-parcel-pieces.js';
import { assertParcelVersion, lockParcel } from './parcel-store.js';
import { assertNoOpenProblem, evaluateLocked } from './parcel-verdict.js';
import { gapAuditValues } from './release-parcel.js';
export const ownerSendBack: Handler<typeof contract.ownerSendBack> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  if (parcel.status !== 'stopped') throw new DomainError(MATCH_MESSAGES.onlyStoppedSendBack);
  await assertNoOpenProblem(tx, ctx, parcel.id);
  assertParcelVersion(parcel, input.version);
  const result = await evaluateLocked(tx, ctx, parcel);
  await tx.client.query(`update parcels set resolution = 'sent_back', recheck_piece_id = null where shop_id = $1 and id = $2`, [
    shopId,
    parcel.id,
  ]);
  const moved = await moveParcelPieces(tx, ctx, { parcel, from: ['with_owner'], to: 'draft', operation: 'parcel_send_back' });
  let job: { code: string; before: string } | null = null;
  if (parcel.job_id !== null) {
    const { rows } = await tx.client.query<{ id: string; code: string; karigar_id: string; status: string; version: number }>(
      'select id, code, karigar_id, status, version from karigar_jobs where shop_id = $1 and id = $2 for update',
      [shopId, parcel.job_id],
    );
    const locked = rows[0];
    const updated = await updateVersioned<{ version: number }>(tx.client, ctx.shop, {
      table: 'karigar_jobs',
      id: locked.id,
      expectedVersion: locked.version,
      set: { status: 'on_bench' },
    });
    await emitJobChanged(tx, ctx, { code: locked.code, karigarId: locked.karigar_id, version: updated.version, status: 'on_bench' });
    job = { code: locked.code, before: locked.status };
  }
  await auditChange(tx, ctx, {
    kind: 'parcel_sent_back',
    entityId: parcel.code,
    ref: parcel.code,
    summary: `Parcel ${parcel.code} sent back to the karigar${job ? `; job ${job.code} is on the bench again` : ''}`,
    before: { resolution: parcel.resolution, jobStatus: job?.before ?? null },
    after: { resolution: 'sent_back', jobStatus: job ? 'on_bench' : null, ...gapAuditValues(result), piecesMoved: moved.length },
  });
  return { ok: true };
};
