/**
 * Token request limits (EP-25-S9): R tokens per proposal and O per owner in a fixed window,
 * counted in the shared `rate_limit_counters` store of the EP-03-S11 hook, so every api instance
 * counts in the same rows and the counts survive a restart. Runs before any token is created or
 * sent. The count is written in the operation's transaction: a refused request rolls back its own
 * hit, so the counters hold the tokens actually sent.
 */
import { EDIT_MESSAGES, MIN } from '@goldsmith/shared';
import type { EditTokenLimitsConfig } from '../config.js';
import { ApiError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { countHits } from '../security/rate-counter-store.js';

export const proposalBucket = (editId: string): string => `edit_token:proposal:${editId}`;
export const ownerBucket = (userId: string): string => `edit_token:owner:${userId}`;

/** Throws `rate_limited` "Too many codes sent…" when this request is over R or O. */
export async function assertTokenRequestAllowed(tx: Tx, ctx: OperationCtx, editId: string, limits: EditTokenLimitsConfig): Promise<void> {
  const { hits } = await countHits(tx.client, {
    shopId: ctx.shop.shopId,
    buckets: [proposalBucket(editId), ownerBucket(ctx.by.id)],
    windowMs: limits.windowMinutes * MIN,
    now: ctx.at,
  });
  const [perProposal, perOwner] = hits;
  if (perProposal > limits.perProposal || perOwner > limits.perOwner) {
    throw new ApiError('rate_limited', EDIT_MESSAGES.tooManyCodes);
  }
}
