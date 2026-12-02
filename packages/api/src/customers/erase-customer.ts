/**
 * Erase Customer personal data (EP-17-S13): for an approved deletion request the owner clears the
 * name (it reads "Erased customer"), phone, address, birthday and anniversary, sets the status
 * `erased` and the consent copy to false. City and notes stay (no rule asks for them to go). The
 * record is never deleted, so its piece history and consent events stay linked. The audit entry
 * names the erased fields and the request reference; it holds no value (G22).
 *
 * `eraseCustomerRecord` is the erase itself, shared with the deletion-run job (EP-39-S9), which
 * acts as System.
 */
import { CUSTOMER_MESSAGES, type contract, ERASED_CUSTOMER_NAME } from '@goldsmith/shared';
import type pg from 'pg';
import { type AuditActor, appendAudit } from '../audit/audit-writer.js';
import type { ShopContext } from '../db/shop-context.js';
import { updateVersioned } from '../db/versioned.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { type CustomerRow, loadCustomerForUpdate } from './customer-store.js';
export const ERASED_FIELDS = ['name', 'phone', 'address', 'dob', 'anniversary'] as const;
export interface EraseCustomerRecord {
  customer: Pick<CustomerRow, 'id' | 'code' | 'version'>;
  actor: AuditActor;
  at: Date;
  deletionRequestRef: string;
  reason: string;
  /** The version the caller read; defaults to the customer row's. */
  expectedVersion?: number;
}
/** Clear the customer's personal fields and append `customer_erased`, on the caller's transaction. */
export async function eraseCustomerRecord(client: pg.PoolClient, shop: ShopContext, input: EraseCustomerRecord): Promise<void> {
  const { customer } = input;
  await updateVersioned(client, shop, {
    table: 'customers',
    id: customer.id,
    expectedVersion: input.expectedVersion ?? customer.version,
    set: {
      name: ERASED_CUSTOMER_NAME,
      phone: null,
      address: null,
      dob: null,
      anniversary: null,
      status: 'erased',
      opted_in: false,
    },
  });
  await appendAudit(client, {
    shopId: shop.shopId,
    at: input.at,
    actor: input.actor,
    kind: 'customer_erased',
    entityId: customer.code,
    summary: `Customer ${customer.code} erased`,
    detail: JSON.stringify({ erasedFields: ERASED_FIELDS, deletionRequestRef: input.deletionRequestRef }),
    reason: input.reason,
    ref: input.deletionRequestRef,
  });
}
export const eraseCustomer: Handler<typeof contract.eraseCustomer> = async (tx, ctx, input) => {
  if (input.deletionRequestRef === '') throw new ValidationError('deletionRequestRef', CUSTOMER_MESSAGES.deletionRequestRef);
  if (input.reason === '') throw new ValidationError('reason', CUSTOMER_MESSAGES.deletionReason);
  const customer = await loadCustomerForUpdate(tx, ctx.shop, input.customerId);
  await eraseCustomerRecord(tx.client, ctx.shop, {
    customer,
    actor: { kind: 'user', ...ctx.by },
    at: ctx.at,
    deletionRequestRef: input.deletionRequestRef,
    reason: input.reason,
    expectedVersion: input.version,
  });
  return { ok: true };
};
