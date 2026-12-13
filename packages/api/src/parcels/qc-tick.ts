/**
 * QC Tick (EP-21-S8): the three checks on one piece, by the Owner or a staff member the owner
 * switched QC on for (`users.can_qc`, not a role). Other staff are refused with PARCEL_MESSAGES.qcNotAllowed
 * before anything is read. The parcel is locked and must be open (S13); the piece must be on it and not sent back
 * (a send-back stands until the re-tag, user decision on review finding 3). All three parts
 * must be true (the hallmark part is true when the piece's hallmark matches or the piece has none,
 * which passes with no warning; `no_hallmark` records which of the two it was) ("Confirm all three
 * checks first.") and the re-weigh must equal the tag's gross in integer units, else the differs
 * sentence. One check row per parcel and piece: a check already stored answers success and writes
 * nothing (S8 AC5). The row holds the answers, who checked, their name, the server time and the
 * re-weigh.
 */
import { type contract, DomainError, notInParcelMessage, PARCEL_MESSAGES, reweighText } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import type { Handler } from '../pipeline/registry.js';
import { mayDoQc } from '../users/qc-access.js';
import { assertParcelOpen, lockParcel } from './parcel-store.js';
import { assertPieceNotStopped, lockPiece } from './tag-write.js';
export const qcTick: Handler<typeof contract.qcTick> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  if (!(await mayDoQc(tx.client, shopId, ctx.by.id))) throw new DomainError(PARCEL_MESSAGES.qcNotAllowed);
  const parcel = await lockParcel(tx, ctx, input.parcelId);
  assertParcelOpen(parcel);
  const piece = await lockPiece(tx, ctx, input.tagNo);
  assertPieceNotStopped(piece);
  if (piece === null || piece.parcel_id !== parcel.id) throw new DomainError(notInParcelMessage(input.tagNo.toUpperCase()));
  if (piece.retag_requested_at !== null) throw new DomainError(PARCEL_MESSAGES.sentBackRetagFirst);
  if (!(input.scaleAgrees && input.hallmark && input.deductions)) throw new DomainError(PARCEL_MESSAGES.confirmAllChecks);
  const noHallmark = input.noHallmark === true;
  const grossUnits = Number(piece.gross_units);
  if (input.reweighG !== grossUnits) throw new DomainError(reweighText(grossUnits, input.reweighG));
  const existing = await tx.client.query('select 1 from parcel_qc_ticks where shop_id = $1 and parcel_id = $2 and piece_id = $3', [
    shopId,
    parcel.id,
    piece.id,
  ]);
  if ((existing.rowCount ?? 0) > 0) {
    auditNoChange(tx.client);
    return { ok: true };
  }
  await tx.client.query(
    `insert into parcel_qc_ticks (shop_id, parcel_id, piece_id, position, scale_agrees, hallmark, no_hallmark, deductions,
                                  checked_by, checked_by_name, checked_at, reweigh_units)
     select $1, $2, $3, coalesce(max(position) + 1, 0), true, true, $8, true, $4, $5, $6, $7
       from parcel_qc_ticks where shop_id = $1 and parcel_id = $2`,
    [shopId, parcel.id, piece.id, ctx.by.id, ctx.by.name, ctx.at, input.reweighG, noHallmark],
  );
  await auditChange(tx, ctx, {
    kind: 'qc_checked',
    entityId: piece.tag_no,
    ref: parcel.code,
    summary: `Tag ${piece.tag_no} checked on parcel ${parcel.code}`,
    before: { checked: false },
    after: { checked: true, scaleAgrees: true, hallmark: true, noHallmark, deductions: true, reweighG: input.reweighG },
  });
  return { ok: true };
};
