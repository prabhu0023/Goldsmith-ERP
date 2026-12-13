/**
 * The parcel intake operations (EP-21), for owner and staff: record a parcel's arrival (with or
 * without a job), add or remove trays before tagging, the parcels-in list, one parcel, tag and re-tag a
 * piece, the three checks and the send-back. EP-23's release calls `assertEveryPieceChecked` from
 * parcel-store.ts. EP-23 adds the verdict read, the release and the owner's three ways out (send
 * back, re-check a tag, accept the loss) with the karigar's recent gaps; `moveParcelPieces` is the
 * piece seam EP-22 replaces.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { addParcelWeighings } from './add-parcel-weighings.js';
import { listParcels } from './list-parcels.js';
import { ownerAcceptLoss } from './owner-accept-loss.js';
import { ownerRecheckTag } from './owner-recheck-tag.js';
import { ownerSendBack } from './owner-send-back.js';
import { qcTick } from './qc-tick.js';
import { readKarigarRecentGaps } from './read-karigar-recent-gaps.js';
import { readParcel } from './read-parcel.js';
import { readParcelVerdict } from './read-parcel-verdict.js';
import { recordParcelArrival } from './record-parcel-arrival.js';
import { recordParcelTagWeight } from './record-parcel-tag-weight.js';
import { releaseParcel } from './release-parcel.js';
import { removeParcelWeighing } from './remove-parcel-weighing.js';
import { saveTag } from './save-tag.js';
import { sendTagBack } from './send-tag-back.js';
import { updateTag } from './update-tag.js';
export { moveParcelPieces } from './move-parcel-pieces.js';
export { assertEveryPieceChecked } from './parcel-store.js';
export { assertNoOpenProblem, syncParcelVerdict } from './parcel-verdict.js';
export const parcelHandlers: Handlers<typeof contract> = {
  recordParcelArrival,
  addParcelWeighings,
  removeParcelWeighing,
  recordParcelTagWeight,
  listParcels,
  readParcel,
  saveTag,
  updateTag,
  qcTick,
  sendTagBack,
  readParcelVerdict,
  releaseParcel,
  ownerSendBack,
  ownerRecheckTag,
  ownerAcceptLoss,
  readKarigarRecentGaps,
};
