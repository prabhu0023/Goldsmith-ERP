/**
 * Decide Deletion request (EP-39-S8): the owner approves or refuses an open request, with a
 * reason ("Give a reason." when empty). The row is locked, so of two decisions at once one
 * commits and the other then finds it decided: a request that is no longer `open` is a conflict,
 * as is a version the caller did not read. The decision, the version check and the audit entry
 * share one transaction.
 *
 * Approving fixes what the run erases (deletion-targets.ts) and schedules the deletion-run job
 * (EP-39-S9) for now. Refusing changes nothing of the customer. The audit entry holds the
 * statuses and the reason only.
 */
import { type contract, DELETION_REQUEST_MESSAGES } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { scheduleJob } from '../jobs/job-store.js';
import { ApiError, NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { DELETION_RUN_JOB, DELETION_RUN_MAX_ATTEMPTS } from './deletion-run.js';
import { deletionTargets } from './deletion-targets.js';
const STALE = 'Someone else changed this deletion request. Reload and try again.';
interface RequestRow {
  id: string;
  status: string;
  version: number;
  customer_id: string;
  customer_code: string;
  customer_phone: string | null;
}
export const decideDeletionRequest: Handler<typeof contract.decideDeletionRequest> = async (tx, ctx, input) => {
  if (input.reason === '') throw new ValidationError('reason', DELETION_REQUEST_MESSAGES.reason);
  const { rows } = await tx.client.query<RequestRow>(
    `select d.id, d.status, d.version, d.customer_id, c.code as customer_code, c.phone as customer_phone
       from deletion_requests d
       join customers c on c.shop_id = d.shop_id and c.id = d.customer_id
      where d.shop_id = $1 and d.code = $2
      for update of d`,
    [ctx.shop.shopId, input.requestId],
  );
  const request = rows[0];
  if (!request) throw new NotFoundError('Deletion request', input.requestId);
  if (request.status !== 'open') throw new ApiError('conflict', DELETION_REQUEST_MESSAGES.alreadyDecided);
  if (request.version !== input.version) throw new ApiError('conflict', STALE);
  const approve = input.decision === 'approve';
  const status = approve ? 'approved' : 'refused';
  const targets = approve
    ? await deletionTargets(tx.client, ctx.shop, { id: request.customer_id, phone: request.customer_phone })
    : null;
  await tx.client.query(
    `update deletion_requests
        set status = $3, decided_by = $4, decided_at = $5, reason = $6, targets = $7
      where shop_id = $1 and id = $2`,
    [ctx.shop.shopId, request.id, status, ctx.by.id, ctx.at, input.reason, targets === null ? null : JSON.stringify(targets)],
  );
  await appendAudit(tx.client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: approve ? 'deletion_request_approved' : 'deletion_request_refused',
    entityId: input.requestId,
    summary: `Deletion request ${input.requestId} ${status} for customer ${request.customer_code}`,
    reason: input.reason,
    ref: request.customer_code,
    before: { status: 'open' },
    after: { status },
  });
  if (approve) {
    await scheduleJob(tx.client, ctx.shop, {
      jobName: DELETION_RUN_JOB,
      runKey: input.requestId,
      dueAt: ctx.at,
      maxAttempts: DELETION_RUN_MAX_ATTEMPTS,
      now: ctx.at,
      payload: { requestId: input.requestId },
    });
  }
  return { ok: true };
};
