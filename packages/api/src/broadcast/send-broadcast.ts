/**
 * Send Broadcast (EP-34-S7): the session user starts a draft through startBroadcast, which holds
 * every check and the writes. A save that carries an older version is refused (409). A repeat
 * with the same Idempotency-Key never reaches this handler: the pipeline answers the first result,
 * so no second broadcast is made and no customer gets two messages (S7 AC4).
 */
import type { contract } from '@goldsmith/shared';
import { ApiError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { BROADCAST_CONFLICT, readBroadcastRow } from './broadcast-store.js';
import { type ShowcaseLinkConfig, startBroadcast } from './start-broadcast.js';

export const createSendBroadcast =
  (link: ShowcaseLinkConfig): Handler<typeof contract.sendBroadcast> =>
  async (tx, ctx, input) => {
    const draft = await readBroadcastRow(tx.client, ctx.shop, input.broadcastId, true);
    // Only a draft carries a version a screen can have read; any other state is answered by startBroadcast.
    if (draft.status === 'draft' && draft.version !== input.version) throw new ApiError('conflict', BROADCAST_CONFLICT);
    const started = await startBroadcast(tx.client, ctx.shop, {
      broadcastId: input.broadcastId,
      actor: { kind: 'user', ...ctx.by },
      now: ctx.at,
      link,
    });
    return { ok: true, id: started.code };
  };
