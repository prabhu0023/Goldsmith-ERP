/**
 * Helpers for the EP-27 scrap tests: the production app with Rajesh Verma (staff, `h.session`),
 * Deepak Rao (staff), Sanjay Seth (owner, `h.owner`) and a karigar, a metal pool of 812.5800 g
 * and TAG-7701 (Temple Haram: gross 84.5000 g, stones 6.1000 g, net 78.4000 g, 108 days in stock).
 */
import { type Harness, type HarnessOptions, SERVER_NOW } from '../support/api-harness.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addStockPiece } from '../stock/stock-test-helpers.js';
import { type StockOutHarness, startStockOutHarness } from '../stock/stock-out-test-helpers.js';
import type { PieceState } from '@goldsmith/shared';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const POOL_UNITS = 8_125_800;
export const NET_UNITS = 784_000;

export async function startScrapHarness(options: HarnessOptions = {}): Promise<StockOutHarness> {
  const h = await startStockOutHarness(options);
  await addLedgerEntry(h.pool, h.shop, { kind: 'opening', deltaUnits: POOL_UNITS, note: 'Opening balance' });
  return h;
}

/** TAG-7701 (or another tag) with the epic's weights, in `status`, 108 days after it entered stock. */
export const addScrapPiece = (h: Harness, tagNo = 'TAG-7701', status: PieceState = 'in_stock') =>
  addStockPiece(h.pool, h.shop, {
    tagNo,
    name: 'Temple Haram',
    status,
    purity: '22K',
    grossUnits: 845_000,
    stoneUnits: 61_000,
    inStockAt: status === 'draft' ? null : new Date(SERVER_NOW.getTime() - 108 * DAY_MS),
  });

export interface SeedRequest {
  code: string;
  tagNo: string;
  status?: 'pending' | 'scrapped' | 'declined';
  reason?: string;
  requestedById?: string | null;
  requestedByName?: string;
  requestedAt?: Date;
  decidedById?: string | null;
  decidedByName?: string | null;
  decidedAt?: Date | null;
}

/** A scrap request row written straight to the table (the way the seed does). */
export async function seedScrapRequest(h: Harness, r: SeedRequest): Promise<void> {
  await h.pool.query(
    `insert into scrap_requests
       (shop_id, code, piece_id, reason, requested_by_id, requested_by_name, requested_at, status, decided_by_id, decided_by_name, decided_at)
     select $1, $2, p.id, $4, $5, $6, $7, $8, $9, $10, $11 from pieces p where p.shop_id = $1 and p.tag_no = $3`,
    [
      h.shop.shopId,
      r.code,
      r.tagNo,
      r.reason ?? '108 days unsold. Melt and remake in a lighter style.',
      r.requestedById === undefined ? h.userId : r.requestedById,
      r.requestedByName ?? 'Rajesh Verma',
      r.requestedAt ?? new Date(SERVER_NOW.getTime() - 3 * 60 * 60 * 1000),
      r.status ?? 'pending',
      r.decidedById ?? null,
      r.decidedByName ?? null,
      r.decidedAt ?? null,
    ],
  );
}

export interface ScrapRow {
  code: string;
  tag_no: string;
  status: string;
  reason: string;
  requested_by_id: string | null;
  requested_by_name: string | null;
  requested_at: Date | null;
  decided_by_id: string | null;
  decided_by_name: string | null;
  decided_at: Date | null;
  pool_entry_code: string | null;
}

/** The shop's scrap requests, by code; of one tag when given. */
export async function scrapRows(h: Harness, tagNo?: string): Promise<ScrapRow[]> {
  const { rows } = await h.pool.query<ScrapRow>(
    `select sr.code, p.tag_no, sr.status, sr.reason, sr.requested_by_id, sr.requested_by_name, sr.requested_at,
            sr.decided_by_id, sr.decided_by_name, sr.decided_at, sr.pool_entry_code
       from scrap_requests sr join pieces p on p.id = sr.piece_id
      where sr.shop_id = $1 and ($2::text is null or p.tag_no = $2) order by sr.code`,
    [h.shop.shopId, tagNo ?? null],
  );
  return rows;
}

/** The audit entries of one kind, oldest first. */
export async function auditOfKind(h: Harness, kind: string) {
  const { rows } = await h.pool.query<{
    actor_id: string | null;
    actor_name: string;
    actor_role: string;
    entity_type: string;
    entity_id: string;
    reference: string | null;
    summary: string;
    reason: string | null;
    before_value: Record<string, unknown> | null;
    after_value: Record<string, unknown> | null;
  }>(
    `select actor_id, actor_name, actor_role, entity_type, entity_id, reference, summary, reason, before_value, after_value
       from audit_entries where shop_id = $1 and kind = $2 order by at, id`,
    [h.shop.shopId, kind],
  );
  return rows;
}

/** How many live events the shop's outbox holds, for "nothing was queued". */
export async function outboxCount(h: Harness): Promise<number> {
  return Number((await h.pool.query('select count(*) from outbox_events where shop_id = $1', [h.shop.shopId])).rows[0].count);
}

export const requestScrapOn = (h: Harness, tagNo: string, reason: string, session = h.session, key?: string) =>
  h.call('requestScrap', { tagNo, reason }, { session, idempotencyKey: key });

export const ownerScrapOn = (h: StockOutHarness, requestId: string, session = h.owner) =>
  h.call('ownerScrap', { requestId }, { session });
export const declineOn = (h: StockOutHarness, requestId: string, session = h.owner) =>
  h.call('ownerDeclineScrap', { requestId }, { session });
/** A parked piece (with_owner, 108 days in stock) and its pending request, as the seed holds TAG-7701 and SR-101. */
export async function parkedWithRequest(h: Harness, code: string, tagNo: string, requestedAt?: Date): Promise<void> {
  await addScrapPiece(h, tagNo, 'with_owner');
  await seedScrapRequest(h, { code, tagNo, requestedAt });
}
/** The shop's recovered pool entries, oldest first. */
export async function recoveredEntries(h: Harness) {
  const { rows } = await h.pool.query<{ code: string; delta_units: number; note: string | null; ref_type: string | null; ref_id: string | null }>(
    `select code, delta_units::int as delta_units, note, ref_type, ref_id from pool_entries
      where shop_id = $1 and kind = 'recovered' order by code`,
    [h.shop.shopId],
  );
  return rows;
}
/** The pool balance in units. */
export async function poolUnits(h: Harness): Promise<number> {
  return Number((await h.pool.query('select balance_units from metal_pools where shop_id = $1', [h.shop.shopId])).rows[0].balance_units);
}
/** The shop's pool entries (all kinds), by code. */
export async function poolEntryCodes(h: Harness): Promise<string[]> {
  return (await h.pool.query<{ code: string }>('select code from pool_entries where shop_id = $1 order by code', [h.shop.shopId])).rows.map((r) => r.code);
}
/** The operation context of the owner at the harness's server time, for calling a module inside a transaction. */
export const ownerCtx = (h: StockOutHarness) => ({
  by: { id: h.ownerId, name: 'Sanjay Seth', role: 'owner' as const },
  at: SERVER_NOW,
  shop: h.shop,
});
