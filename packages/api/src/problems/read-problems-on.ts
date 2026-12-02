/**
 * Read Problems on a target (EP-24-S8 AC4): the open problems on one parcel, job or piece, oldest
 * first, for the banners. Scoped by role as the list is: a karigar asking about a parcel or a piece
 * is forbidden, and another karigar's job answers not_found (as loadJobInScope does); staff see
 * parcels and pieces only. An unknown target is not_found. Reads lock nothing.
 */
import { type contract, normaliseTagNumber, PROBLEM_MESSAGES, type ProblemTargetKind } from '@goldsmith/shared';
import { callerKarigarId } from '../auth/karigar-scope.js';
import { ForbiddenError, NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';
import { openProblemsOn, toProblemView } from './problem-store.js';
export const readProblemsOn: Handler<typeof contract.readProblemsOn> = async (tx, ctx, input) => {
  const { targetKind } = input;
  if (ctx.by.role === 'karigar' && targetKind !== 'job') throw new ForbiddenError(PROBLEM_MESSAGES.karigarOwnJobOnly);
  if (ctx.by.role === 'staff' && targetKind === 'job') throw new ForbiddenError();
  const target = await RESOLVE[targetKind](tx, ctx, input.targetId);
  const problems = await openProblemsOn(tx, ctx, targetKind, target.uuid);
  return { ok: true, problems: problems.map((p) => toProblemView(p, target.code)) };
};
type Resolve = (tx: Tx, ctx: OperationCtx, id: string) => Promise<{ uuid: string; code: string }>;
const parcel: Resolve = async (tx, ctx, id) => {
  const { rows } = await tx.client.query<{ id: string; code: string }>('select id, code from parcels where shop_id = $1 and code = $2', [
    ctx.shop.shopId,
    id,
  ]);
  if (!rows[0]) throw new NotFoundError('Parcel', id);
  return { uuid: rows[0].id, code: rows[0].code };
};
const job: Resolve = async (tx, ctx, id) => {
  const { rows } = await tx.client.query<{ id: string; code: string; karigar_id: string }>(
    'select id, code, karigar_id from karigar_jobs where shop_id = $1 and code = $2',
    [ctx.shop.shopId, id],
  );
  const row = rows[0];
  if (!row) throw new NotFoundError('Job', id);
  if (ctx.by.role === 'karigar' && (await callerKarigarId(tx, ctx)) !== row.karigar_id) throw new NotFoundError('Job', id);
  return { uuid: row.id, code: row.code };
};
const piece: Resolve = async (tx, ctx, id) => {
  const tag = normaliseTagNumber(id);
  const { rows } = await tx.client.query<{ id: string; tag_no: string }>('select id, tag_no from pieces where shop_id = $1 and tag_no = $2', [
    ctx.shop.shopId,
    tag,
  ]);
  if (!rows[0]) throw new NotFoundError('Piece', tag);
  return { uuid: rows[0].id, code: rows[0].tag_no };
};
const RESOLVE: Record<ProblemTargetKind, Resolve> = { parcel, job, piece };
