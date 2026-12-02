/**
 * Create Deletion request (EP-39-S7): staff or the owner record that a customer asked, in person,
 * to have their personal data deleted. The request is `open`, received at the server time and
 * recorded by the caller; nothing of the customer changes. One open request per customer: a
 * second is refused with DELETION_REQUEST_MESSAGES.alreadyOpen, and the partial unique index
 * decides two records at the same moment. An unknown or erased customer is not_found.
 *
 * The audit entry names the request and the customer code only (no name or phone). The owners
 * get a `deletion_request_open` notice; its variables are scrubbed by the deletion run.
 */
import { type contract, DELETION_REQUEST_MESSAGES } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { loadCustomerForUpdate } from '../customers/customer-store.js';
import { nextCode } from '../db/codes.js';
import { usersWithRoles } from '../notifications/event-rules.js';
import { createNotifications } from '../notifications/notification-store.js';
import { ApiError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
const alreadyOpen = () => new ApiError('rule_refused', DELETION_REQUEST_MESSAGES.alreadyOpen);
export const createDeletionRequest: Handler<typeof contract.createDeletionRequest> = async (tx, ctx, input) => {
  const customer = await loadCustomerForUpdate(tx, ctx.shop, input.customerId);
  const open = await tx.client.query(
    `select 1 from deletion_requests where shop_id = $1 and customer_id = $2 and status = 'open'`,
    [ctx.shop.shopId, customer.id],
  );
  if (open.rows.length > 0) throw alreadyOpen();
  const code = await nextCode(tx.client, ctx.shop, { table: 'deletion_requests', prefix: 'DR', pad: 3 });
  try {
    await tx.client.query(
      `insert into deletion_requests (shop_id, code, customer_id, received_via, received_at, recorded_by)
       values ($1, $2, $3, $4, $5, $6)`,
      [ctx.shop.shopId, code, customer.id, input.receivedVia, ctx.at, ctx.by.id],
    );
  } catch (err) {
    const { code: pgCode, constraint } = (err ?? {}) as { code?: unknown; constraint?: unknown };
    if (pgCode === '23505' && constraint === 'deletion_requests_one_open') throw alreadyOpen();
    throw err;
  }
  await appendAudit(tx.client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'deletion_request_recorded',
    entityId: code,
    summary: `Deletion request ${code} recorded for customer ${customer.code}`,
    detail: JSON.stringify({ customerId: customer.code, receivedVia: input.receivedVia }),
    ref: customer.code,
  });
  await createNotifications(tx, ctx.shop, {
    sourceKey: `deletion_request:${code}`,
    sourceEventName: 'Deletion request recorded',
    kind: 'deletion_request_open',
    entityType: 'deletion_request',
    entityId: code,
    variables: { requestId: code, customerName: customer.name },
    recipients: await usersWithRoles(tx.client, ctx.shop, ['owner']),
    at: ctx.at,
  });
  return { ok: true, id: code };
};
