/**
 * Send wishes now (EP-33-S4): each chosen customer and occasion goes through queueWish in this
 * transaction, and the result says per item whether it was queued, already wished, skipped (not
 * opted in) or refused. A chosen sender slot must be switched on (S7 AC5), else nothing changes.
 */
import { type contract, DomainError, shopDate, WISH_MESSAGES } from '@goldsmith/shared';
import { auditNoChange } from '../audit/audited-operation.js';
import type { Handler } from '../pipeline/registry.js';
import { queueWish, type QueueWishResult } from './queue-wish.js';
import { wishSlots } from './wish-store.js';
export const sendWishes: Handler<typeof contract.sendWishes> = async (tx, ctx, input) => {
  if (input.senderSlot !== undefined) {
    const slot = (await wishSlots(tx.client, ctx.shop)).find((s) => s.wish_sender_slot === input.senderSlot);
    if (!slot?.active) throw new DomainError(WISH_MESSAGES.slotInactive(input.senderSlot));
  }
  const date = shopDate(ctx.at.getTime());
  const results: QueueWishResult[] = [];
  for (const item of input.items) {
    results.push(
      await queueWish(tx.client, ctx.shop, {
        customerCode: item.customerId,
        occasion: item.occasion,
        date,
        senderSlot: input.senderSlot,
        actor: { kind: 'user', ...ctx.by },
        now: ctx.at,
      }),
    );
  }
  if (!results.some((r) => r.outcome === 'queued')) auditNoChange(tx.client);
  return { ok: true, results };
};
