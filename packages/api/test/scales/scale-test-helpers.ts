/**
 * Shared set-up for the scale registry tests (EP-14): the production app with the owner Sanjay
 * Seth, the staff user Rajesh Verma (`h.session`) and a karigar user, and three scales: the seed's
 * Bench balance and Platform scale, and a retired Old balance.
 */
import { insertScoped } from '../../src/db/shop-context.js';
import type { OperationCtx } from '../../src/pipeline/registry.js';
import type { Tx } from '../../src/pipeline/operation-transaction.js';
import { withTransaction } from '../../src/db/transaction.js';
import { newSession, newUser, SERVER_NOW } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';

export const UNKNOWN_SCALE = 'Pick the scale this was weighed on.';
export const validation = (field: string, message = UNKNOWN_SCALE) => ({
  status: 400,
  body: { code: 'validation', message, field },
});
export const FORBIDDEN_KARIGAR = { status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } };

export interface ScaleHarness extends UsersHarness {
  karigarSession: string;
  /** Scale uuids by code. */
  ids: Record<string, string>;
  /** Run `fn` in a transaction with a ctx for the staff user, as an operation would. */
  inTx<T>(fn: (tx: Tx, ctx: OperationCtx) => Promise<T>): Promise<T>;
}

export async function addScale(
  h: UsersHarness,
  code: string,
  name: string,
  readabilityUnits: number,
  capacityUnits: number,
  status: 'active' | 'retired' = 'active',
): Promise<string> {
  const row = await insertScoped<{ id: string }>(h.pool, h.shop, 'scales', {
    code,
    name,
    readability_units: readabilityUnits,
    capacity_units: capacityUnits,
    status,
    ...(status === 'retired' ? { retired_at: new Date('2026-11-01T00:00:00Z') } : {}),
  });
  return row.id;
}

export async function startScaleHarness(): Promise<ScaleHarness> {
  const h = await startUsersHarness();
  const ids: Record<string, string> = {
    'SC-BENCH': await addScale(h, 'SC-BENCH', 'Bench balance', 1, 6_000_000),
    'SC-PLAT': await addScale(h, 'SC-PLAT', 'Platform scale', 100, 300_000_000),
    'SC-OLD': await addScale(h, 'SC-OLD', 'Old balance', 10, 2_000_000, 'retired'),
  };
  const karigarUserId = await newUser(h.pool, h.shop, { name: 'Vijay Kumar', role: 'karigar' });
  const karigarSession = await newSession(h.pool, h.shop, karigarUserId);
  const ctx: OperationCtx = { by: { id: h.userId, name: 'Rajesh Verma', role: 'staff' }, at: SERVER_NOW, shop: h.shop };
  return Object.assign(h, {
    karigarSession,
    ids,
    inTx: <T>(fn: (tx: Tx, ctx: OperationCtx) => Promise<T>) =>
      withTransaction(h.pool, (client) => fn({ client, afterCommit: () => {} }, ctx)),
  });
}
