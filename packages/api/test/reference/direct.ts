/** Run a service function directly in one transaction on `pool`, as `by` at `at` (no HTTP, no session). */
import type pg from 'pg';
import { withTransaction } from '../../src/db/transaction.js';
import type { Tx } from '../../src/pipeline/operation-transaction.js';
import type { OperationCtx } from '../../src/pipeline/registry.js';
import type { TestShop } from '../db/db-test-helpers.js';
export function runDirect<T>(pool: pg.Pool, shop: TestShop, at: Date, fn: (tx: Tx, ctx: OperationCtx) => Promise<T>): Promise<T> {
  const ctx: OperationCtx = { by: { id: '00000000-0000-0000-0000-000000000000', name: 'Test', role: 'staff' }, at, shop };
  return withTransaction(pool, (client) => fn({ client, afterCommit: () => undefined }, ctx));
}
