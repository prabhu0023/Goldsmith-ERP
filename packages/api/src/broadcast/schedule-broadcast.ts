/**
 * Schedule and cancel a broadcast (EP-34-S10). The time is picked in Asia/Kolkata and stored in
 * UTC; it must be after the server clock. Scheduling sets status 'scheduled' and one
 * `broadcast-schedule` delay job (run key: the broadcast code) due at that time, held to 09:00
 * when it falls in WhatsApp quiet hours (whatsappSendAt). Cancelling is for a scheduled broadcast
 * only and sets it back to a draft. Both lock the broadcast row, as the job does when it starts
 * the send, so a cancel and a start cannot both win. Each writes broadcast_scheduled.
 */
import { BROADCAST_MESSAGES, type contract, DomainError, shopLocalToUtc, whatsappSendAt } from '@goldsmith/shared';
import { appendAudit, auditChange } from '../audit/audit-writer.js';
import { cancelJob, scheduleJob } from '../jobs/job-store.js';
import { ApiError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { attachedPieces, BROADCAST_CONFLICT, readBroadcastRow } from './broadcast-store.js';

export const BROADCAST_SCHEDULE_JOB = 'broadcast-schedule';
export const BROADCAST_SCHEDULE_MAX_ATTEMPTS = 5;

export const scheduleBroadcast: Handler<typeof contract.scheduleBroadcast> = async (tx, ctx, input) => {
  const draft = await readBroadcastRow(tx.client, ctx.shop, input.broadcastId, true);
  if (draft.status !== 'draft' && draft.status !== 'scheduled') throw new DomainError(BROADCAST_MESSAGES.alreadySent);
  if (draft.version !== input.version) throw new ApiError('conflict', BROADCAST_CONFLICT);
  const at = shopLocalToUtc(input.sendAt);
  if (at === null) throw new ValidationError('sendAt', BROADCAST_MESSAGES.pickTime);
  if (at <= ctx.at.getTime()) throw new DomainError(BROADCAST_MESSAGES.pickFuture);
  const scheduledFor = new Date(at);
  const { rows } = await tx.client.query<{ version: number }>(
    `update broadcasts set status = 'scheduled', scheduled_for = $3 where shop_id = $1 and id = $2 returning version`,
    [ctx.shop.shopId, draft.id, scheduledFor],
  );
  const pieces = await attachedPieces(tx.client, ctx.shop, draft.id);
  await appendAudit(tx.client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'broadcast_scheduled',
    entityType: 'broadcast',
    entityId: draft.code,
    summary: `Broadcast ${draft.code} scheduled for ${input.sendAt} (Asia/Kolkata)`,
    after: { scheduledFor: scheduledFor.toISOString(), audience: draft.audience, pieceIds: pieces.map((p) => p.tag_no) },
  });
  await scheduleJob(tx.client, ctx.shop, {
    jobName: BROADCAST_SCHEDULE_JOB,
    runKey: draft.code,
    dueAt: new Date(whatsappSendAt(at)),
    maxAttempts: BROADCAST_SCHEDULE_MAX_ATTEMPTS,
    now: ctx.at,
    payload: { broadcastId: draft.code },
  });
  return { ok: true, version: rows[0].version, scheduledFor: scheduledFor.toISOString() };
};

export const cancelScheduledBroadcast: Handler<typeof contract.cancelScheduledBroadcast> = async (tx, ctx, input) => {
  const draft = await readBroadcastRow(tx.client, ctx.shop, input.broadcastId, true);
  if (draft.status === 'draft') throw new DomainError(BROADCAST_MESSAGES.notScheduled);
  if (draft.status !== 'scheduled') throw new DomainError(BROADCAST_MESSAGES.alreadySent);
  const { rows } = await tx.client.query<{ version: number }>(
    `update broadcasts set status = 'draft', scheduled_for = null where shop_id = $1 and id = $2 returning version`,
    [ctx.shop.shopId, draft.id],
  );
  await cancelJob(tx.client, ctx.shop, BROADCAST_SCHEDULE_JOB, draft.code);
  await auditChange(tx, ctx, {
    kind: 'broadcast_scheduled',
    entityType: 'broadcast',
    entityId: draft.code,
    summary: `Broadcast ${draft.code} schedule cancelled`,
    before: { status: 'scheduled' },
    after: { status: 'draft' },
  });
  return { ok: true, version: rows[0].version };
};
