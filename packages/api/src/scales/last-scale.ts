/**
 * The scale the caller picked last (EP-14-S9). One row per user holds the scale and the session
 * that picked it. The read returns it only while that session is live and the scale active, so
 * sign-out (EP-04-S11) and expiry (EP-04-S12) clear the default, and the same user's other device
 * sees it meanwhile. A preference, not a shop record: no audit entry.
 */
import { type contract, SCALE_MESSAGES } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler, OperationCtx } from '../pipeline/registry.js';

export const setMyLastScale: Handler<typeof contract.setMyLastScale> = async (tx, ctx, input) => {
  if (ctx.sessionId === undefined) throw new Error('setMyLastScale needs a session');
  const { rows } = await tx.client.query<{ id: string }>(
    `select id from scales where shop_id = $1 and code = $2 and status = 'active'`,
    [ctx.shop.shopId, input.scaleId],
  );
  if (rows.length === 0) throw new ValidationError('scaleId', SCALE_MESSAGES.unknownScale);
  await rememberScale(tx, ctx, rows[0].id, ctx.sessionId);
  return { ok: true };
};
/** Remember `scaleUuid` as the caller's scale for this session (also called by the parcel arrival, EP-21-S2). */
export async function rememberScale(tx: Tx, ctx: OperationCtx, scaleUuid: string, sessionId: string): Promise<void> {
  await tx.client.query(
    `insert into user_scale_preference (shop_id, user_id, scale_id, session_id, updated_at)
     values ($1, $2, $3, $4, $5)
     on conflict (user_id) do update
       set scale_id = excluded.scale_id, session_id = excluded.session_id, updated_at = excluded.updated_at`,
    [ctx.shop.shopId, ctx.by.id, scaleUuid, sessionId, ctx.at],
  );
}

export const readMyLastScale: Handler<typeof contract.readMyLastScale> = async (tx, ctx) => {
  const { rows } = await tx.client.query<{ code: string }>(
    `select s.code
       from user_scale_preference p
       join scales s on s.id = p.scale_id
       join sessions se on se.id = p.session_id
      where p.shop_id = $1 and p.user_id = $2 and s.status = 'active'
        and se.ended_at is null and se.expires_at > $3`,
    [ctx.shop.shopId, ctx.by.id, ctx.at],
  );
  return { ok: true, scaleId: rows[0]?.code ?? null };
};
