/**
 * Helpers for the EP-22 lifecycle tests. Until EP-23 (release), EP-24 (stop and clear), EP-26
 * (sale) and EP-27 (scrap) exist, pieces are seeded in a state with SQL and moved through the
 * fixture operations sellPiece and movePieceState, which call the transition module.
 */
import type { PieceState } from '@goldsmith/shared';
import { insertScoped } from '../../src/db/shop-context.js';
import { addKarigar, addPiece, type TestShop } from '../db/db-test-helpers.js';
import { addParcel } from '../live/live-test-helpers.js';
import { type Harness, type HarnessOptions, newSession, newUser, startHarness } from '../support/api-harness.js';

/**
 * The fixture operations that call updatePieceState must write its audit kinds (EP-06-S2 AC4):
 * the transition, and edit_voided when a sale or scrap voids an open edit proposal (EP-25-S11).
 */
export const STOCK_AUDIT_KINDS = {
  sellPiece: ['piece_state_changed', 'edit_voided'],
  movePieceState: ['piece_state_changed', 'edit_voided'],
  stockOut: ['stock_out', 'piece_state_changed', 'edit_voided'],
} as const;

export interface StockHarness extends Harness {
  /** Deepak Rao (staff) and his session; the harness user is Rajesh Verma (staff). */
  deepak: { id: string; session: string };
}

export async function startStockHarness(options: HarnessOptions = {}): Promise<StockHarness> {
  const h = await startHarness({ poolSize: 30, auditKinds: STOCK_AUDIT_KINDS, ...options });
  const id = await newUser(h.pool, h.shop, { name: 'Deepak Rao', role: 'staff' });
  return Object.assign(h, { deepak: { id, session: await newSession(h.pool, h.shop, id) } });
}

export interface SeedPiece {
  status?: PieceState;
  prevStatus?: PieceState | null;
  parcelId?: string | null;
  inStockAt?: Date | null;
}

/** A piece seeded straight into a state (in stock unless told otherwise); returns its id. */
export async function seedPiece(h: Harness, tag: string, values: SeedPiece = {}): Promise<string> {
  const id = await addPiece(h.pool, h.shop, tag);
  const status = values.status ?? 'in_stock';
  await h.pool.query(
    'update pieces set status = $2, prev_status = $3, parcel_id = $4, in_stock_at = $5 where id = $1',
    [
      id,
      status,
      values.prevStatus ?? (status === 'stopped' ? 'in_stock' : null),
      values.parcelId ?? null,
      values.inStockAt === undefined ? (status === 'in_stock' ? new Date('2026-11-01T05:00:00Z') : null) : values.inStockAt,
    ],
  );
  return id;
}

/** A parcel with `count` draft pieces TAG-<first>…; returns the parcel id and the tags. */
export async function seedDraftParcel(h: Harness, code: string, count: number, first: number): Promise<{ parcelId: string; tags: string[] }> {
  const parcelId = await addParcel(h.pool, h.shop, code, await addKarigar(h.pool, h.shop, `KG-${code}`));
  const tags = Array.from({ length: count }, (_, i) => `TAG-${first + i}`);
  for (const tag of tags) await seedPiece(h, tag, { status: 'draft', parcelId });
  return { parcelId, tags };
}

export interface StockPiece {
  tagNo: string;
  name?: string;
  status?: PieceState;
  purity?: string | null;
  style?: string | null;
  collection?: string | null;
  /** The piece's own kind, which the stock filters call its category when no category row is set. */
  kind?: string | null;
  huid?: string | null;
  grossUnits?: number;
  stoneUnits?: number;
  /** Defaults to 2026-11-01T05:00Z for an in-stock piece, else null. */
  inStockAt?: Date | null;
  soldAt?: Date | null;
  taggedAt?: Date | null;
  designId?: string | null;
  madeById?: string | null;
  parcelId?: string | null;
}
/** Insert a piece with the stock screen's fields (48.65 g gross, 7.06 g stones); returns its uuid. */
export async function addStockPiece(pool: Harness['pool'], shop: TestShop, piece: StockPiece): Promise<string> {
  const status = piece.status ?? 'in_stock';
  const row = await insertScoped<{ id: string }>(pool, shop, 'pieces', {
    tag_no: piece.tagNo,
    name: piece.name ?? 'Test piece',
    status,
    prev_status: status === 'stopped' ? 'in_stock' : null,
    purity: piece.purity ?? null,
    style: piece.style ?? null,
    collection: piece.collection ?? null,
    kind: piece.kind ?? null,
    huid: piece.huid ?? null,
    gross_units: piece.grossUnits ?? 486_500,
    stone_units: piece.stoneUnits ?? 70_600,
    in_stock_at: piece.inStockAt !== undefined ? piece.inStockAt : status === 'in_stock' ? new Date('2026-11-01T05:00:00Z') : null,
    sold_at: piece.soldAt ?? null,
    tagged_at: piece.taggedAt ?? null,
    design_id: piece.designId ?? null,
    made_by_id: piece.madeById ?? null,
    parcel_id: piece.parcelId ?? null,
  });
  return row.id;
}
export interface PieceRow {
  status: PieceState;
  prev_status: PieceState | null;
  version: number;
  in_stock_at: Date | null;
  sold_at: Date | null;
  stock_out_id: string | null;
  location_id: string;
  gross_units: number;
}

export async function pieceRow(h: Harness, tag: string): Promise<PieceRow> {
  const { rows } = await h.pool.query<PieceRow>(
    `select status, prev_status, version, in_stock_at, sold_at, stock_out_id, location_id, gross_units::int as gross_units
       from pieces where shop_id = $1 and tag_no = $2`,
    [h.shop.shopId, tag],
  );
  return rows[0];
}

export async function transitionsOf(h: Harness, tag: string) {
  const { rows } = await h.pool.query<{
    from_status: string;
    to_status: string;
    prev_status: string | null;
    actor_name: string;
    at: Date;
    reason: string | null;
    operation: string;
    stock_out_id: string | null;
  }>(
    `select t.from_status, t.to_status, t.prev_status, t.actor_name, t.at, t.reason, t.operation, t.stock_out_id
       from piece_state_transitions t join pieces p on p.id = t.piece_id
      where t.shop_id = $1 and p.tag_no = $2 order by t.at, t.id`,
    [h.shop.shopId, tag],
  );
  return rows;
}

export async function stateAuditOf(h: Harness, tag: string) {
  const { rows } = await h.pool.query<{
    actor_name: string;
    actor_role: string;
    at: Date;
    entity_type: string;
    reason: string | null;
    reference: string | null;
    detail: string | null;
    summary: string;
    before_value: Record<string, unknown>;
    after_value: Record<string, unknown>;
  }>(
    `select actor_name, actor_role, at, entity_type, reason, reference, detail, summary, before_value, after_value
       from audit_entries where shop_id = $1 and kind = 'piece_state_changed' and entity_id = $2 order by at, id`,
    [h.shop.shopId, tag],
  );
  return rows;
}

export async function outboxOf(h: Harness, topic: string, entityId?: string) {
  const { rows } = await h.pool.query<{ entity_type: string; entity_id: string; entity_version: number; audience: unknown; payload: unknown }>(
    `select entity_type, entity_id, entity_version, audience, payload from outbox_events
      where shop_id = $1 and topic = $2 and ($3::text is null or entity_id = $3) order by created_at, id`,
    [h.shop.shopId, topic, entityId ?? null],
  );
  return rows;
}

export const refused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });
