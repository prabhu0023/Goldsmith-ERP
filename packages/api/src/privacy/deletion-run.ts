/**
 * The deletion run (EP-39-S9): carries out an approved deletion request. Scheduled by the owner's
 * approval (decide-deletion-request.ts) with the request code in the payload; it does nothing
 * unless the request is `approved`, so a finished (`done`) request is never run twice.
 *
 * In one transaction, each step safe to repeat:
 *   1. erase the customer (EP-17-S13) unless already erased, as "System (deletion run)";
 *   2. clear the customer name, phone and message of the linked leads and set their title to
 *      "Erased customer" (an intake title holds the sender phone or name), the values of their fields,
 *      and the sender, subject, text and content hash of their intake messages (EP-29; the sender
 *      becomes "erased", as a message keeps one, so a redelivery still finds its row);
 *   3. for each linked file not yet removed: detach it from the linked leads. A file still attached
 *      to another owner (a piece, job, order copy or another lead) is kept as it is (FU-107). Any
 *      other file loses its original, thumbnail and display objects, is marked removed (links and
 *      downloads answer not_found) and has its original name, which can carry the customer's
 *      name, replaced. A failed delete throws,
 *      so the whole run rolls back and the scheduler retries it; objects already deleted are
 *      simply deleted again (as file-retention.ts, a delete of a missing object succeeds);
 *   4. replace the customer name in the request's owner notices with "Erased customer";
 *   5. mark the request `done` with the completion time and the scope of erasure;
 *   6. append `deletion_run_done` with the scope (kinds and counts, no values).
 * Piece history (customer_history) and earlier audit entries are not touched (G22 plan default).
 */
import { ERASED_CUSTOMER_NAME, type DeletionScope } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { ERASED_FIELDS, eraseCustomerRecord } from '../customers/erase-customer.js';
import type { ShopContext } from '../db/shop-context.js';
import type { ObjectStorage } from '../files/object-storage.js';
import type { FileLog } from '../files/store-file.js';
import { systemActorName } from '../jobs/job-audit.js';
import type { JobDefinition } from '../jobs/job-definition.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { DeletionTargets } from './deletion-targets.js';
export const DELETION_RUN_JOB = 'deletion-run';
export const DELETION_RUN_MAX_ATTEMPTS = 5;
const LABEL = 'deletion run';
/** The original name a removed file keeps in place of one that could name the customer. */
const ERASED_FILE_NAME = 'erased';
/** The sender an erased intake message keeps (inbound_messages needs a phone or an address). */
const ERASED_SENDER = 'erased';
export interface DeletionRunDeps {
  /** File storage; without it a run that has files to remove fails (and is retried). */
  storage?: ObjectStorage;
  log: FileLog;
}
interface RequestRow {
  id: string;
  code: string;
  status: string;
  reason: string | null;
  customer_id: string;
  targets: DeletionTargets | null;
}
interface FileRow {
  id: string;
  code: string;
  storage_key: string;
  thumbnail_key: string | null;
  display_key: string | null;
}
/** Carry out the approved request `code` at `now`, in the caller's transaction; null when there is nothing to do. */
export async function runDeletion(
  tx: Tx,
  shop: ShopContext,
  deps: DeletionRunDeps,
  code: string,
  now: Date,
): Promise<DeletionScope | null> {
  const client = tx.client;
  const { rows } = await client.query<RequestRow>(
    `select id, code, status, reason, customer_id, targets from deletion_requests
      where shop_id = $1 and code = $2 for update`,
    [shop.shopId, code],
  );
  const request = rows[0];
  if (request?.status !== 'approved') return null;
  const targets: DeletionTargets = request.targets ?? { customerId: request.customer_id, leadIds: [], fileIds: [] };
  const actor = { kind: 'system', name: systemActorName(LABEL) } as const;
  // 1. The customer record.
  const { rows: customers } = await client.query<{ id: string; code: string; version: number; status: string }>(
    'select id, code, version, status from customers where shop_id = $1 and id = $2 for no key update',
    [shop.shopId, request.customer_id],
  );
  const customer = customers[0];
  if (!customer) throw new Error(`Deletion request ${code}: its customer is missing`);
  if (customer.status !== 'erased') {
    await eraseCustomerRecord(client, shop, {
      customer,
      actor,
      at: now,
      deletionRequestRef: code,
      reason: request.reason ?? 'Deletion request approved',
    });
  }
  // 2. The linked leads.
  if (targets.leadIds.length > 0) {
    await client.query(
      `update leads set customer_name = null, phone = null, message = null, title = $3
        where shop_id = $1 and id = any($2::uuid[])
          and (customer_name is not null or phone is not null or message is not null or title is distinct from $3)`,
      [shop.shopId, targets.leadIds, ERASED_CUSTOMER_NAME],
    );
    await client.query(
      `update lead_fields set value = null, corrected_value = null
        where shop_id = $1 and lead_id = any($2::uuid[]) and (value is not null or corrected_value is not null)`,
      [shop.shopId, targets.leadIds],
    );
    await client.query(
      `update inbound_messages
          set sender_phone = case when sender_phone is null then null else $3::text end,
              sender_address = case when sender_address is null then null else $3::text end,
              sender_name = null, subject = null, raw_text = null, content_hash = null
        where shop_id = $1 and lead_id = any($2::uuid[])`,
      [shop.shopId, targets.leadIds, ERASED_SENDER],
    );
  }
  // 3. The files attached to them.
  const { rows: files } = targets.fileIds.length
    ? await client.query<FileRow>(
        `select id, code, storage_key, thumbnail_key, display_key from stored_files
          where shop_id = $1 and id = any($2::uuid[]) and removed_at is null
          order by code for update`,
        [shop.shopId, targets.fileIds],
      )
    : { rows: [] as FileRow[] };
  if (files.length > 0 && !deps.storage) throw new Error('File storage is not configured');
  for (const file of files) {
    await client.query('delete from attachments where shop_id = $1 and file_id = $2 and lead_id = any($3::uuid[])', [
      shop.shopId,
      file.id,
      targets.leadIds,
    ]);
    const { rows: others } = await client.query('select 1 from attachments where shop_id = $1 and file_id = $2 limit 1', [
      shop.shopId,
      file.id,
    ]);
    if (others.length > 0) continue;
    const keys = [file.storage_key, file.thumbnail_key, file.display_key].filter((k): k is string => k !== null);
    for (const key of keys) {
      try {
        await deps.storage?.delete(key);
      } catch (err) {
        deps.log(`[privacy] deletion run ${code} could not delete an object of ${file.code} (${err instanceof Error ? err.message : String(err)})`);
        throw err;
      }
    }
    await client.query('update stored_files set removed_at = $3, original_name = $4 where shop_id = $1 and id = $2', [
      shop.shopId,
      file.id,
      now,
      ERASED_FILE_NAME,
    ]);
  }
  // 4. The owner notices about this request.
  await client.query(
    `update notifications set variables = jsonb_set(variables, '{customerName}', to_jsonb($3::text))
      where shop_id = $1 and entity_type = 'deletion_request' and entity_id = $2 and variables ? 'customerName'
        and variables ->> 'customerName' is distinct from $3`,
    [shop.shopId, code, ERASED_CUSTOMER_NAME],
  );
  // 5. The request.
  const scope: DeletionScope = {
    customer: 1,
    leads: targets.leadIds.length,
    files: targets.fileIds.length,
    erasedFields: [...ERASED_FIELDS],
  };
  await client.query(
    `update deletion_requests set status = 'done', completed_at = $3, scope = $4 where shop_id = $1 and id = $2`,
    [shop.shopId, request.id, now, JSON.stringify(scope)],
  );
  // 6. The audit entry.
  await appendAudit(client, {
    shopId: shop.shopId,
    at: now,
    actor,
    kind: 'deletion_run_done',
    entityId: code,
    summary: `Deletion request ${code} carried out for customer ${customer.code}`,
    detail: JSON.stringify(scope),
    ref: customer.code,
  });
  return scope;
}
/** The job the approval schedules (delay), one occurrence per request code. */
export function deletionRunJob(deps: DeletionRunDeps): JobDefinition {
  return {
    name: DELETION_RUN_JOB,
    label: LABEL,
    schedule: { kind: 'delay' },
    maxAttempts: DELETION_RUN_MAX_ATTEMPTS,
    async handler(tx, ctx) {
      const code = ctx.payload.requestId;
      if (typeof code !== 'string' || code === '') throw new Error('deletion-run needs the request code in its payload');
      const scope = await runDeletion(tx, ctx.shop, deps, code, ctx.now);
      if (scope) {
        tx.afterCommit(() =>
          deps.log(`[jobs] deletion-run ${code} done customer=${scope.customer} leads=${scope.leads} files=${scope.files}`),
        );
      }
    },
  };
}
