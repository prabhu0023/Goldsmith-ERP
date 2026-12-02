/**
 * Set-up for the exact-match gate tests (EP-23). BATCH-2026-044 is weighed as one reading on the
 * Bench balance (485.5000 g, 38.2000 g stones) with the 12-item list. Earlier tags are seeded by
 * SQL at 40.0000 g with 3.0000 g stones on the Bench balance; the pendant, TAG-9112, is the 12th
 * and is saved through the API with the gap the test asks for, so 11 × 40.0000 + 45.5000 =
 * 485.5000 g and 11 × 3.0000 + 5.2000 = 38.2000 g make the parcel exact.
 */
import { unitsToGrams } from '@goldsmith/shared';
import type { Harness } from '../support/api-harness.js';
import { addDraftPieces, addHandedParcel, KINDS, type ParcelShop, parcelVersion, weighedParcel } from '../parcels/parcel-test-helpers.js';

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

/** Audit entries of one kind in the shop, oldest first; `operation` is a piece move's calling operation (EP-22 detail). */
export async function entriesOf(h: Harness, s: ParcelShop, kind: string) {
  const { rows } = await h.pool.query<{
    entity_id: string;
    reference: string | null;
    reason: string | null;
    operation: string | null;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
    detail: string | null;
  }>(
    `select entity_id, reference, reason,
            case when kind = 'piece_state_changed' and detail like '{%' then detail::jsonb ->> 'operation' end as operation,
            before_value as before, after_value as after, detail from audit_entries
      where shop_id = $1 and kind = $2 order by at, id`,
    [s.shop.shopId, kind],
  );
  // EP-22's piece_state_changed entries carry the calling operation in detail ({"operation": …}).
  return rows.map(({ detail, ...row }) => ({ ...row, operation: operationOf(detail) }));
}
function operationOf(detail: string | null): string | null {
  if (detail === null || !detail.startsWith('{')) return null;
  const parsed = JSON.parse(detail) as { operation?: unknown };
  return typeof parsed.operation === 'string' ? parsed.operation : null;
}

/** Outbox rows of one topic in the shop. */
export async function outboxOf(h: Harness, s: ParcelShop, topic: string) {
  const { rows } = await h.pool.query<{ entity_id: string; entity_version: number; audience: { channels: string[] }; payload: unknown }>(
    'select entity_id, entity_version, audience, payload from outbox_events where shop_id = $1 and topic = $2 order by insert_order',
    [s.shop.shopId, topic],
  );
  return rows;
}
/** BATCH-2026-044 weighed with 11 seeded tags and the pendant saved with these gaps; returns its uuid. */
export async function twelveTagged(h: Harness, s: ParcelShop, grossGap = 0, stoneGap = 0): Promise<string> {
  const parcelId = await weighedParcel(h, s);
  await seedTags(h, s, parcelId);
  const res = await h.call('saveTag', pendant(grossGap, stoneGap), { session: s.staff });
  if (res.status !== 200) throw new Error(`pendant answered ${res.status} ${JSON.stringify(res.body)}`);
  return parcelId;
}
/** A check row for every piece of the parcel, as qcTick leaves them. */
export async function checkAll(h: Harness, s: ParcelShop, parcelId: string): Promise<void> {
  await h.pool.query(
    `insert into parcel_qc_ticks (shop_id, parcel_id, piece_id, position, scale_agrees, hallmark, deductions)
     select $1, $2, p.id, row_number() over (order by p.tag_no), true, true, true
       from pieces p where p.shop_id = $1 and p.parcel_id = $2
     on conflict do nothing`,
    [s.shop.shopId, parcelId],
  );
}
/** BATCH-2026-044 stopped on a mismatch (pendant 0.1380 g short): 12 pieces with the owner. */
export async function stoppedParcel(h: Harness, s: ParcelShop): Promise<string> {
  const parcelId = await twelveTagged(h, s, -1380);
  const { status } = await storedParcel(h, s);
  if (status !== 'stopped') throw new Error(`BATCH-2026-044 is ${status}, not stopped`);
  return parcelId;
}
/** Call `op` on BATCH-2026-044 (or `code`) at the parcel's current version. */
export async function atVersion(h: Harness, s: ParcelShop, op: string, body: Record<string, unknown>, session: string, code = PARCEL) {
  return h.call(op, { parcelId: code, version: await parcelVersion(h, s, code), ...body }, { session });
}
/** An open raised problem on the parcel, raised by Rajesh (staff) through EP-24's raiseProblem; it stops an open parcel. */
export async function openProblem(h: Harness, s: ParcelShop, code = PARCEL): Promise<string> {
  const res = await h.call('raiseProblem', { targetKind: 'parcel', targetId: code, text: 'Two kemp stones are loose.' }, { session: s.staff });
  if (res.status !== 200) throw new Error(`raiseProblem answered ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}
/**
 * Job `code` of Mahesh Soni, handed over in the parcel: 447.3000 g issued unless told, linked to
 * the parcel and to every piece already in it (tag saves after this take the parcel's job).
 */
export async function linkJob(
  h: Harness,
  s: ParcelShop,
  parcelId: string,
  { code = 'MO-2026-118', goldIssuedUnits = 4_473_000, status = 'handed_over' }: { code?: string; goldIssuedUnits?: number; status?: string } = {},
): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into karigar_jobs (shop_id, code, karigar_id, title, qty, status, sent_at, due_date, target_gross_units, target_net_units,
                               tolerance_units, gold_issued_units, parcel_id)
     values ($1, $2, $3, 'Kundan bridal set', 12, $4, $5, $5, 4855000, 4473000, 5000, $6, $7) returning id`,
    [s.shop.shopId, code, s.karigarId, status, new Date('2026-11-10T05:00:00Z'), goldIssuedUnits, parcelId],
  );
  await h.pool.query('update parcels set job_id = $2 where id = $1', [parcelId, rows[0].id]);
  await h.pool.query('update pieces set job_id = $2 where parcel_id = $1', [parcelId, rows[0].id]);
  return rows[0].id;
}
/** The parcel's release columns. */
export async function releaseRow(h: Harness, s: ParcelShop, code = PARCEL) {
  const { rows } = await h.pool.query<{
    status: string;
    stage: number;
    resolution: string | null;
    recheck_piece_id: string | null;
    released_at: Date | null;
    released_by: string | null;
    released_by_name: string | null;
    gap_net_units: number | null;
    loss_units: number | null;
    loss_reason: string | null;
  }>(
    `select status, stage, resolution, recheck_piece_id, released_at, released_by, released_by_name, gap_net_units, loss_units, loss_reason
       from parcels where shop_id = $1 and code = $2`,
    [s.shop.shopId, code],
  );
  return rows[0];
}
/** An earlier parcel of Mahesh Soni (or `karigarId`), released with this signed gap at `releasedAt`. */
export async function addReleasedParcel(
  h: Harness,
  s: ParcelShop,
  code: string,
  gapUnits: number,
  releasedAt: Date,
  karigarId = s.karigarId,
): Promise<string> {
  const id = await addHandedParcel(h, s, code, { karigarId });
  await h.pool.query(
    `update parcels set status = 'released', stage = 3, verdict = case when $2::bigint = 0 then 'exact' else 'last_digit' end,
            gap_net_units = $2, released_at = $3, released_by_name = 'Rajesh Verma'
      where id = $1`,
    [id, gapUnits, releasedAt],
  );
  return id;
}
