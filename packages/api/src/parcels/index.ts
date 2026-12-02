/**
 * The parcel intake operations (EP-21), for owner and staff: record a parcel's arrival (with or
 * without a job), add or remove trays before tagging, the parcels-in list, one parcel, tag and re-tag a
 * piece, the three checks and the send-back. EP-23's release calls `assertEveryPieceChecked` from
 * parcel-store.ts.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { addParcelWeighings } from './add-parcel-weighings.js';
import { listParcels } from './list-parcels.js';
import { qcTick } from './qc-tick.js';
import { readParcel } from './read-parcel.js';
import { recordParcelArrival } from './record-parcel-arrival.js';
import { removeParcelWeighing } from './remove-parcel-weighing.js';
import { saveTag } from './save-tag.js';
import { sendTagBack } from './send-tag-back.js';
import { updateTag } from './update-tag.js';
export { assertEveryPieceChecked } from './parcel-store.js';
export const parcelHandlers: Handlers<typeof contract> = {
  recordParcelArrival,
  addParcelWeighings,
  removeParcelWeighing,
  listParcels,
  readParcel,
  saveTag,
  updateTag,
  qcTick,
  sendTagBack,
};
