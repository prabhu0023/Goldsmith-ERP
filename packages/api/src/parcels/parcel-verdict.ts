/**
 * The server's exact-match verdict (EP-23-S1, S2, S7). `syncParcelVerdict` is the one function
 * that decides a stop: Save Tag and Update Tag call it inside their transaction, with the parcel
 * row locked, after the stage recompute.
 *
 *   - It works the verdict out from the stored rows (`evaluateLocked`): the parcel's weighings, its
 *     pieces that are not scrapped, the items on its list, and the ceiling from the registry over
 *     every weighing and every tag weighing (G10). The parcel's own tag weight (EP-23-S15) is added
 *     to what the tags add up to and, when it was weighed on a scale, counts as one more weighing.
 *     Nothing the client sent counts.
 *   - It stores the snapshot on the parcel (verdict, gaps, worst gap, ceiling, counts, when).
 *   - An open parcel that is now a mismatch stops: status `stopped`, `stopped_at` set once, its
 *     draft pieces `with_owner`, one `parcel_stopped` entry and one `parcel.stopped` event.
 *   - The owner's re-check save on a stopped parcel either reopens it (it now matches, exact or
 *     last digit: status `open`, pieces back to `draft`) or stops it again (still a mismatch: the
 *     re-check piece goes back to `with_owner`, another `parcel_stopped` entry and `parcel.stopped`
 *     event, S10 AC4). An incomplete parcel is neither and stays as it is.
 *   - Any other re-evaluation of a stopped parcel keeps it as it is and emits nothing (S7 AC4).
 */
import {
  DomainError,
  evaluateGate,
  type GateEvaluation,
  type GateVerdict,
  halfStepsToGrams,
  MATCH_MESSAGES,
  mgText,
  netUnits,
  type OperationResult,
  type ParcelStatus,
  type RegistryCeiling,
  unitsToGrams,
} from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
import { computeCeilingFor } from '../scales/index.js';
import { moveParcelPieces } from './move-parcel-pieces.js';
import type { LockedParcel } from './parcel-store.js';

export interface LockedEvaluation {
  evaluation: GateEvaluation;
  ceiling: RegistryCeiling;
  /** The parcel's tag weight, units of 0.0001 g; 0 when not entered. */
  tagUnits: number;
}

interface WeightRow {
  source: 'weighing' | 'piece';
  gross_units: number;
  stone_units: number;
  scale_code: string | null;
}

/**
 * The verdict of the parcel from its stored rows. The caller holds the parcel lock when it writes;
 * the read operation calls it without one for a parcel never evaluated. A weighing or tag with no
 * scale (prototype-seeded rows) adds nothing to the ceiling.
 */
export async function evaluateLocked(tx: Tx, ctx: OperationCtx, parcel: Pick<LockedParcel, 'id'>): Promise<LockedEvaluation> {
  const shopId = ctx.shop.shopId;
  const { rows } = await tx.client.query<WeightRow>(
    `select 'weighing' as source, w.gross_units, w.stone_units, s.code as scale_code
       from parcel_weighings w
       left join scales s on s.shop_id = w.shop_id and s.id = w.scale_id
      where w.shop_id = $1 and w.parcel_id = $2
     union all
     select 'piece', p.gross_units, p.stone_units, s.code
       from pieces p
       left join scales s on s.shop_id = p.shop_id and s.id = p.scale_id
      where p.shop_id = $1 and p.parcel_id = $2 and p.status <> 'scrapped'`,
    [shopId, parcel.id],
  );
  const expected = (
    await tx.client.query<{ expected: number }>(
      'select coalesce(sum(item_count), 0)::int as expected from parcel_manifest_rows where shop_id = $1 and parcel_id = $2',
      [shopId, parcel.id],
    )
  ).rows[0].expected;
  const tagRow = (
    await tx.client.query<{ tag_weight_units: number | null; scale_code: string | null }>(
      `select p.tag_weight_units, s.code as scale_code
         from parcels p left join scales s on s.shop_id = p.shop_id and s.id = p.tag_weight_scale_id
        where p.shop_id = $1 and p.id = $2`,
      [shopId, parcel.id],
    )
  ).rows[0];
  const tagUnits = tagRow?.tag_weight_units ?? 0;
  const weight = (r: WeightRow) => ({ grossUnits: r.gross_units, stoneUnits: r.stone_units });
  const ceiling = await computeCeilingFor(tx, ctx, [
    ...rows.flatMap((r) => (r.scale_code ? [{ scaleId: r.scale_code }] : [])),
    ...(tagRow?.scale_code ? [{ scaleId: tagRow.scale_code }] : []),
  ]);
  const evaluation = evaluateGate({
    weighings: rows.filter((r) => r.source === 'weighing').map(weight),
    pieces: rows.filter((r) => r.source === 'piece').map(weight),
    expected,
    halfSteps: ceiling.halfSteps,
    tagUnits,
  });
  return { evaluation, ceiling, tagUnits };
}

/** The snapshot columns, in the order of `snapshotValues`. */
const SNAPSHOT_COLUMNS = [
  'verdict',
  'gap_gross_units',
  'gap_stone_units',
  'gap_net_units',
  'worst_gap_units',
  'ceiling_half_steps',
  'ceiling_line',
  'weighing_count',
  'expected_count',
  'tagged_count',
  'evaluated_at',
] as const;

const snapshotValues = ({ evaluation: ev, ceiling }: LockedEvaluation, at: Date): unknown[] => [
  ev.verdict,
  ev.gap?.gross ?? null,
  ev.gap?.stone ?? null,
  ev.gap?.net ?? null,
  ev.worst,
  ceiling.halfSteps,
  ceiling.line,
  ceiling.weighings,
  ev.expected,
  ev.tagged,
  at,
];

/**
 * Store the snapshot on the parcel, with any extra columns (status, stopped_at, or the release
 * columns in `set`, names fixed by the caller) in the same update; returns the parcel's new version.
 */
export async function writeSnapshot(
  tx: Tx,
  ctx: OperationCtx,
  parcelId: string,
  result: LockedEvaluation,
  extra: { status?: ParcelStatus; stop?: boolean; set?: Readonly<Record<string, unknown>> } = {},
): Promise<number> {
  const values = snapshotValues(result, ctx.at);
  const sets = SNAPSHOT_COLUMNS.map((c, i) => `${c} = $${i + 3}`);
  let n = SNAPSHOT_COLUMNS.length + 2;
  if (extra.status) {
    sets.push(`status = $${++n}`);
    values.push(extra.status);
  }
  if (extra.stop) {
    sets.push(`stopped_at = coalesce(stopped_at, $${++n})`);
    values.push(ctx.at);
  }
  for (const [column, value] of Object.entries(extra.set ?? {})) {
    sets.push(`${column} = $${++n}`);
    values.push(value);
  }
  const { rows } = await tx.client.query<{ version: number }>(
    `update parcels set ${sets.join(', ')} where shop_id = $1 and id = $2 returning version`,
    [ctx.shop.shopId, parcelId, ...values],
  );
  return rows[0].version;
}

export interface VerdictSync {
  verdict: GateVerdict;
  status: ParcelStatus;
  /** The parcel's version after the sync. */
  version: number;
  stopped: boolean;
}

/** Evaluate, store the snapshot and stop, re-stop or reopen the parcel (see the file comment). */
export async function syncParcelVerdict(
  tx: Tx,
  ctx: OperationCtx,
  parcel: LockedParcel,
  { recheckSave = false }: { recheckSave?: boolean } = {},
): Promise<VerdictSync> {
  const result = await evaluateLocked(tx, ctx, parcel);
  const { verdict } = result.evaluation;
  const mismatch = verdict === 'mismatch';
  if (parcel.status === 'open' && mismatch) {
    const version = await writeSnapshot(tx, ctx, parcel.id, result, { status: 'stopped', stop: true });
    await recordStop(tx, ctx, parcel, result, version, { status: 'open' });
    return { verdict, status: 'stopped', version, stopped: true };
  }
  if (parcel.status === 'stopped' && recheckSave && mismatch) {
    const version = await writeSnapshot(tx, ctx, parcel.id, result);
    await recordStop(tx, ctx, parcel, result, version, { status: 'stopped', resolution: parcel.resolution });
    return { verdict, status: 'stopped', version, stopped: true };
  }
  if (parcel.status === 'stopped' && recheckSave && (verdict === 'exact' || verdict === 'last_digit')) {
    const version = await writeSnapshot(tx, ctx, parcel.id, result, { status: 'open' });
    await moveParcelPieces(tx, ctx, { parcel, from: ['with_owner'], to: 'draft', operation: 'parcel_reopen' });
    return { verdict, status: 'open', version, stopped: false };
  }
  const version = await writeSnapshot(tx, ctx, parcel.id, result);
  return { verdict, status: parcel.status, version, stopped: false };
}

/** The stop's piece moves, its `parcel_stopped` entry and its `parcel.stopped` event. */
async function recordStop(
  tx: Tx,
  ctx: OperationCtx,
  parcel: LockedParcel,
  { evaluation: ev, ceiling, tagUnits }: LockedEvaluation,
  version: number,
  before: Record<string, unknown>,
): Promise<void> {
  const moved = await moveParcelPieces(tx, ctx, { parcel, from: ['draft'], to: 'with_owner', operation: 'parcel_stop' });
  await auditChange(tx, ctx, {
    kind: 'parcel_stopped',
    entityId: parcel.code,
    ref: parcel.code,
    summary: `Parcel ${parcel.code} stopped: the weights do not agree, off by ${mgText(ev.worst ?? 0)}`,
    reason: 'mismatch',
    before,
    after: {
      status: 'stopped',
      ...(before.resolution !== undefined ? { resolution: null } : {}),
      verdict: ev.verdict,
      // Keys ending in G hold integer units of 0.0001 g (isWeightKey).
      grossGapG: ev.gap?.gross ?? null,
      stoneGapG: ev.gap?.stone ?? null,
      netGapG: ev.gap?.net ?? null,
      worstGapG: ev.worst,
      ceilingHalfSteps: ceiling.halfSteps,
      tagWeightG: tagUnits,
      piecesMoved: moved.length,
    },
  });
  await emitLiveEvent(tx, ctx.shop, 'parcel.stopped', { entityId: parcel.code, entityVersion: version, at: ctx.at, parcelId: parcel.code });
}

/** Refuse while the parcel has an open raised problem (EP-24): "Clear the raised problem first.". */
export async function assertNoOpenProblem(tx: Tx, ctx: OperationCtx, parcelUuid: string): Promise<void> {
  if (await hasOpenProblem(tx, ctx, parcelUuid)) throw new DomainError(MATCH_MESSAGES.clearProblemFirst);
}

/** Whether the parcel (uuid) has an open raised problem (EP-24). */
export async function hasOpenProblem(tx: Tx, ctx: OperationCtx, parcelUuid: string): Promise<boolean> {
  const { rows } = await tx.client.query(
    `select 1 from problems where shop_id = $1 and target_kind = 'parcel' and parcel_id = $2 and status = 'open' limit 1`,
    [ctx.shop.shopId, parcelUuid],
  );
  return rows.length > 0;
}

type Verdict = OperationResult<'readParcelVerdict'>['verdict'];

interface VerdictRow {
  id: string;
  code: string;
  karigar_code: string;
  karigar_name: string;
  job_code: string | null;
  status: ParcelStatus;
  resolution: Verdict['resolution'];
  recheck_tag_no: string | null;
  verdict: GateVerdict;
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
  released_at: Date | null;
  released_by_name: string | null;
  said_gross: number;
  said_stone: number;
  tags_gross: number;
  tags_stone: number;
  tag_weight_units: number | null;
  checked: number;
  version: number;
}

const triple = (gross: number, stone: number) => ({
  grossG: unitsToGrams(gross),
  stoneG: unitsToGrams(stone),
  netG: unitsToGrams(netUnits(gross, stone)),
});

/**
 * The verdict of one parcel for the read operation: the stored snapshot, or, for a parcel never
 * evaluated (`evaluated_at` null, e.g. seeded rows), the same answer worked out and not stored.
 */
export async function readVerdict(tx: Tx, ctx: OperationCtx, code: string): Promise<Verdict> {
  const shopId = ctx.shop.shopId;
  const row = (
    await tx.client.query<VerdictRow>(
      `select p.id, p.code, k.code as karigar_code, k.name as karigar_name, j.code as job_code, p.status, p.resolution,
              rp.tag_no as recheck_tag_no, p.verdict, p.gap_gross_units, p.gap_stone_units, p.gap_net_units, p.worst_gap_units,
              p.ceiling_half_steps, p.ceiling_line, p.weighing_count, p.expected_count, p.tagged_count, p.evaluated_at,
              p.stopped_at, p.released_at, p.released_by_name, p.version, p.tag_weight_units,
              coalesce((select sum(w.gross_units) from parcel_weighings w where w.shop_id = p.shop_id and w.parcel_id = p.id), 0)::bigint as said_gross,
              coalesce((select sum(w.stone_units) from parcel_weighings w where w.shop_id = p.shop_id and w.parcel_id = p.id), 0)::bigint as said_stone,
              coalesce((select sum(x.gross_units) from pieces x where x.shop_id = p.shop_id and x.parcel_id = p.id and x.status <> 'scrapped'), 0)::bigint as tags_gross,
              coalesce((select sum(x.stone_units) from pieces x where x.shop_id = p.shop_id and x.parcel_id = p.id and x.status <> 'scrapped'), 0)::bigint as tags_stone,
              (select count(*) from parcel_qc_ticks t where t.shop_id = p.shop_id and t.parcel_id = p.id)::int as checked
         from parcels p
         join karigars k on k.shop_id = p.shop_id and k.id = p.karigar_id
         left join karigar_jobs j on j.shop_id = p.shop_id and j.id = p.job_id
         left join pieces rp on rp.shop_id = p.shop_id and rp.id = p.recheck_piece_id
        where p.shop_id = $1 and p.code = $2`,
      [shopId, code],
    )
  ).rows[0];
  if (!row) throw new NotFoundError('Parcel', code);
  let snapshot: {
    verdict: GateVerdict;
    gap: { gross: number; stone: number; net: number } | null;
    worst: number | null;
    halfSteps: number;
    line: string;
    weighings: number;
    expected: number;
    tagged: number;
  };
  if (row.evaluated_at === null) {
    const { evaluation: ev, ceiling } = await evaluateLocked(tx, ctx, row);
    snapshot = {
      verdict: ev.verdict,
      gap: ev.gap,
      worst: ev.worst,
      halfSteps: ceiling.halfSteps,
      line: ceiling.line,
      weighings: ceiling.weighings,
      expected: ev.expected,
      tagged: ev.tagged,
    };
  } else {
    const hasGap = row.gap_gross_units !== null && row.gap_stone_units !== null && row.gap_net_units !== null;
    snapshot = {
      verdict: row.verdict,
      gap: hasGap ? { gross: row.gap_gross_units as number, stone: row.gap_stone_units as number, net: row.gap_net_units as number } : null,
      worst: row.worst_gap_units,
      halfSteps: row.ceiling_half_steps ?? 0,
      line: row.ceiling_line ?? '',
      weighings: row.weighing_count ?? 0,
      expected: row.expected_count ?? 0,
      tagged: row.tagged_count ?? 0,
    };
  }
  const { gap, worst } = snapshot;
  return {
    verdict: snapshot.verdict,
    said: triple(row.said_gross, row.said_stone),
    tags: triple(row.tags_gross + (row.tag_weight_units ?? 0), row.tags_stone),
    pieces: triple(row.tags_gross, row.tags_stone),
    tagWeight: {
      weightG: unitsToGrams(row.tag_weight_units ?? 0),
      text: mgText(row.tag_weight_units ?? 0),
      entered: row.tag_weight_units !== null,
    },
    gap: gap ? { grossG: unitsToGrams(gap.gross), stoneG: unitsToGrams(gap.stone), netG: unitsToGrams(gap.net) } : null,
    gapUnits: gap,
    worstG: worst === null ? null : unitsToGrams(worst),
    worstMg: worst === null ? null : mgText(worst),
    ceiling: {
      halfSteps: snapshot.halfSteps,
      ceilingG: halfStepsToGrams(snapshot.halfSteps),
      line: snapshot.line,
      weighings: snapshot.weighings,
    },
    expected: snapshot.expected,
    tagged: snapshot.tagged,
    checked: row.checked,
    status: row.status,
    resolution: row.resolution,
    recheckTagNo: row.recheck_tag_no,
    openProblem: await hasOpenProblem(tx, ctx, row.id),
    stoppedAt: row.stopped_at?.toISOString() ?? null,
    releasedAt: row.released_at?.toISOString() ?? null,
    releasedByName: row.released_by_name,
    jobId: row.job_code,
    karigar: { id: row.karigar_code, name: row.karigar_name },
    version: row.version,
  };
}
