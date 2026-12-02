/**
 * Set-up for the exact-match gate tests (EP-23). BATCH-2026-044 is weighed as one reading on the
 * Bench balance (485.5000 g, 38.2000 g stones) with the 12-item list. Earlier tags are seeded by
 * SQL at 40.0000 g with 3.0000 g stones on the Bench balance; the pendant, TAG-9112, is the 12th
 * and is saved through the API with the gap the test asks for, so 11 × 40.0000 + 45.5000 =
 * 485.5000 g and 11 × 3.0000 + 5.2000 = 38.2000 g make the parcel exact.
 */
import { unitsToGrams } from '@goldsmith/shared';
import type { Harness } from '../support/api-harness.js';
import { addDraftPieces, KINDS, type ParcelShop } from '../parcels/parcel-test-helpers.js';

export const PARCEL = 'BATCH-2026-044';
/** The 12 items of MANIFEST_12 in list order: 4 Temple Haram, 3 Kundan Choker, 4 Polki Kada, 1 pendant. */
export const TWELVE = [
  ...Array<string>(4).fill(KINDS.haram.code),
  ...Array<string>(3).fill(KINDS.choker.code),
  ...Array<string>(4).fill(KINDS.kada.code),
  KINDS.pendant.code,
];
const SEEDED_GROSS = 400_000;
const SEEDED_STONE = 30_000;

/** The first `count` items as draft tags TAG-9101 on, at 40.0000 g / 3.0000 g on the Bench balance. */
export async function seedTags(h: Harness, s: ParcelShop, parcelId: string, count = 11): Promise<string[]> {
  const tags = await addDraftPieces(h, s, parcelId, TWELVE.slice(0, count));
  await h.pool.query('update pieces set gross_units = $2, stone_units = $3, scale_id = $4 where parcel_id = $1', [
    parcelId,
    SEEDED_GROSS,
    SEEDED_STONE,
    s.scaleIds['SC-BENCH'],
  ]);
  return tags;
}

/** The 12th tag, TAG-9112, weighed so the parcel's gaps are `grossGap` and `stoneGap` units. */
export const pendant = (grossGap = 0, stoneGap = 0) => ({
  parcelId: PARCEL,
  tagNo: 'TAG-9112',
  kindId: KINDS.pendant.code,
  name: 'Meenakari Pendant',
  grossG: unitsToGrams(455_000 + grossGap),
  stoneG: unitsToGrams(52_000 + stoneGap),
  scaleId: 'SC-BENCH',
});

/** The 11th tag, TAG-9111, at the seeded weights. */
export const kada11 = {
  parcelId: PARCEL,
  tagNo: 'TAG-9111',
  kindId: KINDS.kada.code,
  name: 'Polki Kada',
  grossG: unitsToGrams(SEEDED_GROSS),
  stoneG: unitsToGrams(SEEDED_STONE),
  scaleId: 'SC-BENCH',
};

export interface StoredParcel {
  status: string;
  verdict: string;
  gap_gross_units: number | null;
  gap_stone_units: number | null;
  gap_net_units: number | null;
  worst_gap_units: number | null;
  ceiling_half_steps: number | null;
  ceiling_line: string | null;
  weighing_count: number | null;
  expected_count: number | null;
  tagged_count: number | null;
  evaluated_at: Date | null;
  stopped_at: Date | null;
  version: number;
}

export async function storedParcel(h: Harness, s: ParcelShop, code = PARCEL): Promise<StoredParcel> {
  const { rows } = await h.pool.query<StoredParcel>(
    `select status, verdict, gap_gross_units, gap_stone_units, gap_net_units, worst_gap_units, ceiling_half_steps, ceiling_line,
            weighing_count, expected_count, tagged_count, evaluated_at, stopped_at, version
       from parcels where shop_id = $1 and code = $2`,
    [s.shop.shopId, code],
  );
  return rows[0];
}

/** Piece statuses of the parcel, in tag order. */
export async function pieceStatuses(h: Harness, s: ParcelShop, parcelId: string): Promise<string[]> {
  const { rows } = await h.pool.query<{ status: string }>('select status from pieces where shop_id = $1 and parcel_id = $2 order by tag_no', [
    s.shop.shopId,
    parcelId,
  ]);
  return rows.map((r) => r.status);
}

/** Audit entries of one kind in the shop, oldest first. */
export async function entriesOf(h: Harness, s: ParcelShop, kind: string) {
  const { rows } = await h.pool.query<{
    entity_id: string;
    reference: string | null;
    reason: string | null;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }>(
    `select entity_id, reference, reason, before_value as before, after_value as after from audit_entries
      where shop_id = $1 and kind = $2 order by at, id`,
    [s.shop.shopId, kind],
  );
  return rows;
}

/** Outbox rows of one topic in the shop. */
export async function outboxOf(h: Harness, s: ParcelShop, topic: string) {
  const { rows } = await h.pool.query<{ entity_id: string; entity_version: number; audience: { channels: string[] }; payload: unknown }>(
    'select entity_id, entity_version, audience, payload from outbox_events where shop_id = $1 and topic = $2 order by insert_order',
    [s.shop.shopId, topic],
  );
  return rows;
}
