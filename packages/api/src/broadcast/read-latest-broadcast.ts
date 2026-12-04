/**
 * Read Latest broadcast (EP-34-S10 AC1, AC4, S11 AC5, S7 AC5): the code of the shop's newest
 * broadcast that left the draft state, so the Broadcast screen can show a scheduled one with its
 * time and Cancel, or a sent one with its counts and replies, after the person left the screen.
 * A draft is not returned: an unsent draft is not restored. Codes are BC-<year>-NNNN, so the highest code is the newest; the code only, the other reads give the rest.
 */
import type { contract } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
export const readLatestBroadcast: Handler<typeof contract.readLatestBroadcast> = async (tx, ctx) => {
  const { rows } = await tx.client.query<{ code: string }>(
    `select code from broadcasts where shop_id = $1 and status <> 'draft' order by code desc limit 1`,
    [ctx.shop.shopId],
  );
  return { ok: true, id: rows[0]?.code ?? null };
};
