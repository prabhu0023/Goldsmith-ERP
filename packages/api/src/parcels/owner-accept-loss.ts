/**
 * Owner Accept loss (EP-23-S11): the only way a mismatched parcel reaches stock. The parcel must
 * be `stopped` ("Only a stopped parcel needs this."), with no raised problem open, at its version;
 * the reason is trimmed and needs 3 characters; the verdict worked out again from the locked rows
 * must still be `mismatch` ("This parcel does not have a loss to accept."). Then the release
 * effects of S8 run (`finishRelease`: every piece in stock, the job settled), with `resolution`
 * `loss_accepted`, the loss (|net gap|, units of 0.0001 g) and the reason kept on the parcel and in
 * one `loss_accepted` entry against the owner. Nothing is booked on the metal pool (G23).
 */
import { type contract, DomainError, MATCH_MESSAGES, mgText } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import type { Handler } from '../pipeline/registry.js';
import { assertParcelVersion, lockParcel } from './parcel-store.js';
import { assertNoOpenProblem, evaluateLocked } from './parcel-verdict.js';
import { finishRelease, gapAuditValues } from './release-parcel.js';
const MIN_REASON = 3;
export const ownerAcceptLoss: Handler<typeof contract.ownerAcceptLoss> = async (tx, ctx, input) => {
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  if (parcel.status !== 'stopped') throw new DomainError(MATCH_MESSAGES.onlyStoppedLoss);
  // Sent back: the parcel is with the karigar until his next hand-over resets it.
  if (parcel.resolution === 'sent_back') throw new DomainError(MATCH_MESSAGES.sentBack);
  await assertNoOpenProblem(tx, ctx, parcel.id);
  assertParcelVersion(parcel, input.version);
  const reason = input.reason.trim();
  if (reason.length < MIN_REASON) throw new DomainError(MATCH_MESSAGES.lossReason);
  const result = await evaluateLocked(tx, ctx, parcel);
  if (result.evaluation.verdict !== 'mismatch') throw new DomainError(MATCH_MESSAGES.noLossToAccept);
  const lossUnits = Math.abs(result.evaluation.gap?.net ?? 0);
  const released = await finishRelease(tx, ctx, parcel, result, {
    from: ['draft', 'with_owner'],
    operation: 'parcel_accept_loss',
    set: { resolution: 'loss_accepted', loss_units: lossUnits, loss_reason: reason, recheck_piece_id: null },
  });
  await auditChange(tx, ctx, {
    kind: 'loss_accepted',
    entityId: parcel.code,
    ref: parcel.code,
    summary: `Parcel ${parcel.code}: loss of ${mgText(lossUnits)} accepted and released`,
    reason,
    before: { status: 'stopped', resolution: parcel.resolution },
    after: {
      status: 'released',
      resolution: 'loss_accepted',
      // Integer units of 0.0001 g (isWeightKey).
      lossG: lossUnits,
      ...gapAuditValues(result),
      pieces: released.pieces.length,
    },
  });
  return { ok: true };
};
