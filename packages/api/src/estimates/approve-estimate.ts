/**
 * Approve Estimate: a second person approves a pending estimate. The estimate is locked first; it
 * must be pending (an approved or sold one is refused with its own sentence); the person who made
 * it cannot approve it. Any other active owner or staff member can: the permission check already
 * refuses a karigar. One estimate_approvals row (EA-YYYY-NNN), the status moves to approved and
 * one estimate_approved entry is written, all in one transaction.
 */
import { type contract, DomainError, ESTIMATE_MESSAGES, estimateApprovalCodePrefix, shopDate } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import type { Handler } from '../pipeline/registry.js';
import { loadEstimateForUpdate } from './estimate-store.js';

export const approveEstimate: Handler<typeof contract.approveEstimate> = async (tx, ctx, input) => {
  const estimate = await loadEstimateForUpdate(tx, ctx.shop, input.estimateId);
  if (estimate.status === 'approved') throw new DomainError(ESTIMATE_MESSAGES.alreadyApproved(estimate.code));
  if (estimate.status === 'sold') throw new DomainError(ESTIMATE_MESSAGES.alreadySold(estimate.code));
  if (estimate.created_by === ctx.by.id) throw new DomainError(ESTIMATE_MESSAGES.ownEstimate);
  const code = await nextCode(tx.client, ctx.shop, {
    table: 'estimate_approvals',
    prefix: estimateApprovalCodePrefix(shopDate(ctx.at.getTime())),
    pad: 3,
  });
  await insertScoped(tx.client, ctx.shop, 'estimate_approvals', {
    code,
    estimate_id: estimate.id,
    approved_by: ctx.by.id,
    approved_at: ctx.at,
  });
  await tx.client.query(`update estimates set status = 'approved' where shop_id = $1 and id = $2`, [ctx.shop.shopId, estimate.id]);
  await appendAudit(tx.client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'estimate_approved',
    entityId: estimate.code,
    ref: code,
    summary: `${estimate.code} approved (${code})`,
    before: { status: 'pending' },
    after: { status: 'approved', approvalId: code },
  });
  return { ok: true, approvalId: code };
};
