/**
 * Read Parcel Verdict (EP-23-S1, S2, S3): the server's verdict of one parcel as stored on its last
 * tag save, with the sums, the ceiling, the counts and the state the match screen shows. A parcel
 * never evaluated gets the same answer worked out, not stored. Staff and owner.
 */
import type { contract } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { readVerdict } from './parcel-verdict.js';
export const readParcelVerdict: Handler<typeof contract.readParcelVerdict> = async (tx, ctx, input) => ({
  ok: true,
  verdict: await readVerdict(tx, ctx, input.parcelId),
});
