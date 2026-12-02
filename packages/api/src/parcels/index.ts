/**
 * The parcel intake operations (EP-21), for owner and staff: record a parcel's arrival (with or
 * without a job), add trays before tagging, the parcels-in list and one parcel. EP-23's release
 * calls `assertEveryPieceChecked` from parcel-store.ts.
 */
import type { contract } from '@goldsmith/shared';
import type { Handlers } from '../pipeline/registry.js';
import { addParcelWeighings } from './add-parcel-weighings.js';
import { listParcels } from './list-parcels.js';
import { readParcel } from './read-parcel.js';
import { recordParcelArrival } from './record-parcel-arrival.js';
export { assertEveryPieceChecked } from './parcel-store.js';
export const parcelHandlers: Handlers<typeof contract> = {
  recordParcelArrival,
  addParcelWeighings,
  listParcels,
  readParcel,
};
