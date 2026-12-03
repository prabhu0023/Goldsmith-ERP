/**
 * Shared set-up for the scale registry tests (EP-14): the production app with the owner Sanjay
 * Seth, the staff user Rajesh Verma (`h.session`) and a karigar user, and three scales: the seed's
 * Bench balance and Platform scale, and a retired Old balance.
 */
import { insertScoped } from '../../src/db/shop-context.js';
import type { OperationCtx } from '../../src/pipeline/registry.js';
import type { Tx } from '../../src/pipeline/operation-transaction.js';
import { withTransaction } from '../../src/db/transaction.js';
import { addKarigar, addPiece } from '../db/db-test-helpers.js';
import { type HarnessOptions, newSession, newUser, SERVER_NOW } from '../support/api-harness.js';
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

export async function startScaleHarness(options: HarnessOptions = {}): Promise<ScaleHarness> {
  const h = await startUsersHarness(options);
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
export const OWNER_ONLY = { status: 403, body: { code: 'forbidden', message: 'Only the owner can change the scales.' } };
export interface ScaleRowView {
  code: string;
  name: string;
  readability_units: number;
  capacity_units: number;
  status: string;
  counter_key: string | null;
  version: number;
  retired_at: Date | null;
  location_id: string;
}
export async function scaleRow(h: UsersHarness, code: string): Promise<ScaleRowView | undefined> {
  const { rows } = await h.pool.query<ScaleRowView>(
    `select code, name, readability_units, capacity_units, status, counter_key, version, retired_at, location_id
       from scales where shop_id = $1 and code = $2`,
    [h.shop.shopId, code],
  );
  return rows[0];
}
export async function scaleCount(h: UsersHarness): Promise<number> {
  return (await h.pool.query('select 1 from scales where shop_id = $1', [h.shop.shopId])).rowCount ?? 0;
}
export interface AuditView {
  kind: string;
  entity_type: string;
  entity_id: string;
  actor_name: string;
  actor_role: string;
  at: Date;
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown> | null;
}
/** The scale audit entries of the harness shop (the fixed test clock gives them one time: sort by kind, not by order). */
export async function scaleAudit(h: UsersHarness, entityId?: string): Promise<AuditView[]> {
  const { rows } = await h.pool.query<AuditView>(
    `select kind, entity_type, entity_id, actor_name, actor_role, at, before_value, after_value
       from audit_entries
      where shop_id = $1 and entity_type = 'scale' and ($2::text is null or entity_id = $2)
      order by at, id`,
    [h.shop.shopId, entityId ?? null],
  );
  return rows;
}
let karigarSeq = 0;
/**
 * A parcel with one weighing (or, with `via: 'piece'`, one tagged piece) on the scale with this
 * code, and `extraPieces` more tagged pieces on it. `status` is the parcel's status; `released`
 * is not an open parcel.
 */
export async function addParcelOnScale(
  h: UsersHarness,
  parcelCode: string,
  scaleCode: string,
  { status = 'open', via = 'weighing', extraPieces = 0 }: { status?: 'open' | 'stopped' | 'released'; via?: 'weighing' | 'piece'; extraPieces?: number } = {},
): Promise<void> {
  const karigarId = await addKarigar(h.pool, h.shop, `KG-ADM-${++karigarSeq}`);
  const scale = (await h.pool.query<{ id: string }>('select id from scales where shop_id = $1 and code = $2', [h.shop.shopId, scaleCode])).rows[0].id;
  const parcel = (
    await insertScoped<{ id: string }>(h.pool, h.shop, 'parcels', {
      code: parcelCode,
      karigar_id: karigarId,
      status,
      ...(status === 'released' ? { released_at: new Date('2026-11-01T00:00:00Z') } : {}),
    })
  ).id;
  if (via === 'weighing') {
    await insertScoped(h.pool, h.shop, 'parcel_weighings', {
      parcel_id: parcel,
      position: 1,
      label: 'Whole parcel',
      scale_id: scale,
      gross_units: 1_000_000,
      stone_units: 0,
    });
  }
  const pieces = (via === 'piece' ? 1 : 0) + extraPieces;
  for (let i = 1; i <= pieces; i++) {
    const piece = await addPiece(h.pool, h.shop, `TAG-${parcelCode}-${i}`);
    await h.pool.query('update pieces set parcel_id = $2, scale_id = $3 where id = $1', [piece, parcel, scale]);
  }
}
