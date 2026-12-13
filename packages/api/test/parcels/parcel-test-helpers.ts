/**
 * Shared set-up for the parcel intake tests (EP-21): a shop of its own per test with Rajesh Verma
 * (staff), Sanjay Seth (owner), the karigar Mahesh Soni (KG-02) with a karigar user, the Bench
 * balance (0.0001 g, 600 g) and the Platform scale (0.01 g, 30 kg), and the four kinds of
 * BATCH-2026-044. A handed-over parcel is inserted as the hand-over leaves it: open, stage 1,
 * no weighings. The tagging tests (FEAT-002) add Deepak Rao, a weighed parcel and the tag body.
 */
import { insertScoped } from '../../src/db/shop-context.js';
import { withTransaction } from '../../src/db/transaction.js';
import type { Tx } from '../../src/pipeline/operation-transaction.js';
import type { OperationCtx } from '../../src/pipeline/registry.js';
import { addKarigar, newShop, type TestShop } from '../db/db-test-helpers.js';
import { addEntry } from '../reference/reference-test-helpers.js';
import { type Harness, newSession, newUser, SERVER_NOW } from '../support/api-harness.js';
export const refused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });
export const KINDS = {
  haram: { code: 'CAT-001', name: 'Temple Haram · Chettinad' },
  choker: { code: 'CAT-002', name: 'Kundan Choker' },
  kada: { code: 'CAT-003', name: 'Polki Kada · pair' },
  pendant: { code: 'CAT-004', name: 'Meenakari Pendant' },
} as const;
/** BATCH-2026-044's list: 4 + 3 + 4 + 1 = 12 items. */
export const MANIFEST_12 = [
  { kindId: KINDS.haram.code, count: 4 },
  { kindId: KINDS.choker.code, count: 3 },
  { kindId: KINDS.kada.code, count: 4 },
  { kindId: KINDS.pendant.code, count: 1 },
];
export const WHOLE_PARCEL = [{ scaleId: 'SC-BENCH', grossG: '485.5000', stoneG: '38.2000' }];
export interface ParcelShop {
  shop: TestShop;
  /** Rajesh Verma (staff, QC switched on). */
  staff: string;
  staffId: string;
  /** Sanjay Seth (owner). */
  owner: string;
  /** Mahesh Soni's karigar user. */
  karigar: string;
  karigarId: string;
  scaleIds: Record<'SC-BENCH' | 'SC-PLAT', string>;
}
export async function newParcelShop(h: Harness, name = 'Parcel shop'): Promise<ParcelShop> {
  const shop = await newShop(h.pool, name);
  const staffId = await newUser(h.pool, shop, { name: 'Rajesh Verma', role: 'staff', canQc: true });
  const ownerId = await newUser(h.pool, shop, { name: 'Sanjay Seth', role: 'owner' });
  const karigarId = await addKarigar(h.pool, shop, 'KG-02');
  await h.pool.query(`update karigars set name = 'Mahesh Soni' where id = $1`, [karigarId]);
  const karigarUser = await newUser(h.pool, shop, { name: 'Mahesh Soni', role: 'karigar', karigarId });
  const scale = async (code: string, scaleName: string, readabilityUnits: number, capacityUnits: number) =>
    (
      await insertScoped<{ id: string }>(h.pool, shop, 'scales', {
        code,
        name: scaleName,
        readability_units: readabilityUnits,
        capacity_units: capacityUnits,
        status: 'active',
      })
    ).id;
  const scaleIds = {
    'SC-BENCH': await scale('SC-BENCH', 'Bench balance', 1, 6_000_000),
    'SC-PLAT': await scale('SC-PLAT', 'Platform scale', 100, 300_000_000),
  };
  for (const kind of Object.values(KINDS)) await addEntry(h.pool, shop, 'categories', kind);
  return {
    shop,
    staff: await newSession(h.pool, shop, staffId),
    staffId,
    owner: await newSession(h.pool, shop, ownerId),
    karigar: await newSession(h.pool, shop, karigarUser),
    karigarId,
    scaleIds,
  };
}
/** A parcel as the hand-over leaves it (open, stage 1, no weighings); returns its uuid. */
export async function addHandedParcel(
  h: Harness,
  s: ParcelShop,
  code = 'BATCH-2026-044',
  values: { arrivedAt?: Date; status?: 'open' | 'stopped' | 'released'; karigarId?: string } = {},
): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into parcels (shop_id, location_id, code, karigar_id, arrived_at, status)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [s.shop.shopId, s.shop.locationId, code, values.karigarId ?? s.karigarId, values.arrivedAt ?? SERVER_NOW, values.status ?? 'open'],
  );
  return rows[0].id;
}
/** A draft piece on the parcel, as a tag save leaves it; returns its uuid. */
export async function addDraftPiece(
  h: Harness,
  s: ParcelShop,
  parcelId: string,
  tagNo: string,
  values: { categoryCode?: string; grossUnits?: number; stoneUnits?: number; taggedAt?: Date; taggedByName?: string; huid?: string } = {},
): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into pieces (shop_id, location_id, tag_no, name, kind, category_id, gross_units, stone_units, status, parcel_id,
                         tagged_by, tagged_by_name, tagged_at, huid)
     select $1, $2, $3, 'Test piece', c.name, c.id, $5, $6, 'draft', $7, $8, $10, $9, $11
       from categories c where c.shop_id = $1 and c.code = $4
     returning id`,
    [
      s.shop.shopId,
      s.shop.locationId,
      tagNo,
      values.categoryCode ?? KINDS.haram.code,
      values.grossUnits ?? 845_000,
      values.stoneUnits ?? 61_000,
      parcelId,
      s.staffId,
      values.taggedAt ?? SERVER_NOW,
      values.taggedByName ?? 'Rajesh Verma',
      values.huid ?? null,
    ],
  );
  return rows[0].id;
}
export async function parcelVersion(h: Harness, s: ParcelShop, code: string): Promise<number> {
  return (await h.pool.query<{ version: number }>('select version from parcels where shop_id = $1 and code = $2', [s.shop.shopId, code]))
    .rows[0].version;
}
/** Record the arrival of a handed-over parcel at its current version. */
export async function recordArrival(
  h: Harness,
  s: ParcelShop,
  code: string,
  body: Record<string, unknown> = {},
  session = s.staff,
): Promise<{ status: number; body: Record<string, unknown> }> {
  return h.call(
    'recordParcelArrival',
    { parcelId: code, version: await parcelVersion(h, s, code), weighings: WHOLE_PARCEL, manifest: MANIFEST_12, ...body },
    { session },
  );
}
/** Counts of what an arrival writes for the parcel. */
export async function storedFor(h: Harness, s: ParcelShop, parcelId: string): Promise<{ weighings: number; rows: number; audits: number }> {
  const count = async (sql: string) => (await h.pool.query<{ n: number }>(sql, [s.shop.shopId, parcelId])).rows[0].n;
  return {
    weighings: await count('select count(*)::int as n from parcel_weighings where shop_id = $1 and parcel_id = $2'),
    rows: await count('select count(*)::int as n from parcel_manifest_rows where shop_id = $1 and parcel_id = $2'),
    audits: await count(
      `select count(*)::int as n from audit_entries where shop_id = $1
          and entity_id = (select code from parcels where id = $2)`,
    ),
  };
}
/** Run `fn` in a transaction with a ctx for Rajesh Verma in the shop, as an operation would. */
export function inTx<T>(h: Harness, s: ParcelShop, fn: (tx: Tx, ctx: OperationCtx) => Promise<T>): Promise<T> {
  const ctx: OperationCtx = { by: { id: s.staffId, name: 'Rajesh Verma', role: 'staff' }, at: SERVER_NOW, shop: s.shop };
  return withTransaction(h.pool, (client) => fn({ client, afterCommit: () => {} }, ctx));
}
/** Item 8 of BATCH-2026-044 as Rajesh types it (S6 AC2), without the optional fields. */
export const TAG_9108 = {
  parcelId: 'BATCH-2026-044',
  tagNo: 'TAG-9108',
  kindId: KINDS.haram.code,
  name: 'Chettinad Temple Nakshi Long Haram',
  grossG: '84.5000',
  stoneG: '6.1000',
  scaleId: 'SC-BENCH',
};
/** A handed-over parcel weighed in as one reading with MANIFEST_12 (or `body`); returns its uuid. */
export async function weighedParcel(h: Harness, s: ParcelShop, code = 'BATCH-2026-044', body: Record<string, unknown> = {}): Promise<string> {
  const id = await addHandedParcel(h, s, code);
  const res = await recordArrival(h, s, code, body);
  if (res.status !== 200) throw new Error(`arrival of ${code} answered ${res.status} ${JSON.stringify(res.body)}`);
  return id;
}
/** Save a tag: TAG_9108 with `body` over it. */
export function saveTag(h: Harness, s: ParcelShop, body: Record<string, unknown> = {}, session = s.staff) {
  return h.call('saveTag', { ...TAG_9108, ...body }, { session });
}
export async function pieceVersion(h: Harness, s: ParcelShop, tagNo: string): Promise<number> {
  return (await h.pool.query<{ version: number }>('select version from pieces where shop_id = $1 and tag_no = $2', [s.shop.shopId, tagNo]))
    .rows[0].version;
}
/** Another staff member of the shop with a session: Deepak Rao by default, with QC off (pass `canQc` to switch it on). */
export async function addStaff(h: Harness, s: ParcelShop, name = 'Deepak Rao', canQc = false): Promise<{ id: string; session: string }> {
  const id = await newUser(h.pool, s.shop, { name, role: 'staff', canQc });
  return { id, session: await newSession(h.pool, s.shop, id) };
}
/** Draft pieces of BATCH-2026-044 by kind, as earlier saves leave them: TAG-9101 on, in order. */
export async function addDraftPieces(h: Harness, s: ParcelShop, parcelId: string, kinds: readonly string[], firstTag = 9101): Promise<string[]> {
  const tags = [];
  for (const [i, categoryCode] of kinds.entries()) {
    const tagNo = `TAG-${firstTag + i}`;
    await addDraftPiece(h, s, parcelId, tagNo, { categoryCode });
    tags.push(tagNo);
  }
  return tags;
}
/** 7 of 12 tagged (S6 AC1): 3 Temple Haram, 3 Kundan Choker and 1 Polki Kada, TAG-9101 to TAG-9107. */
export const SEVEN_TAGGED = [KINDS.haram.code, KINDS.haram.code, KINDS.haram.code, KINDS.choker.code, KINDS.choker.code, KINDS.choker.code, KINDS.kada.code];
/** The parcel's check row for a piece, as qcTick leaves it. */
export async function addCheck(h: Harness, s: ParcelShop, parcelId: string, tagNo: string): Promise<void> {
  await h.pool.query(
    `insert into parcel_qc_ticks (shop_id, parcel_id, piece_id, position, scale_agrees, hallmark, deductions)
     select $1, $2, p.id, coalesce((select max(position) + 1 from parcel_qc_ticks where parcel_id = $2), 0), true, true, true
       from pieces p where p.shop_id = $1 and p.tag_no = $3`,
    [s.shop.shopId, parcelId, tagNo],
  );
}
/** Set a parcel's status (and the owner's re-check) by SQL, as EP-23 and EP-24 will. */
export async function setParcelStatus(
  h: Harness,
  s: ParcelShop,
  code: string,
  status: 'open' | 'stopped' | 'released',
  recheckTagNo?: string,
): Promise<void> {
  await h.pool.query(
    `update parcels set status = $3,
            resolution = case when $4::text is null then null else 'rechecking' end,
            recheck_piece_id = (select id from pieces where shop_id = $1 and tag_no = $4::text)
      where shop_id = $1 and code = $2`,
    [s.shop.shopId, code, status, recheckTagNo ?? null],
  );
}
/** The audit entries of an entity, oldest first. */
export async function auditOf(h: Harness, s: ParcelShop, entityId: string) {
  const { rows } = await h.pool.query<{ kind: string; reference: string | null; actor_name: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }>(
    `select kind, reference, actor_name, before_value as before, after_value as after from audit_entries
      where shop_id = $1 and entity_id = $2 order by at, id`,
    [s.shop.shopId, entityId],
  );
  return rows;
}
