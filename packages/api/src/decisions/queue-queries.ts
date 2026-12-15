/**
 * The rows the owner's queue is built from (EP-32-S1, S3 to S5). One statement each, every one
 * scoped by the shop. Weights stay integer units (bigint comes back as text and is turned into a
 * number here, never a float sum); the card text is the shared decisions-home rules.
 */
import type { EditableField, ProblemTargetKind } from '@goldsmith/shared';
import { EDITS_CARD_NAMED, gramsToUnits } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import { OPEN_EDIT_STATUSES, pageOfEdits } from '../edits/edit-store.js';
import { LAST_GAPS } from '../karigars/scorecard.js';

type Queryable = pg.Pool | pg.PoolClient;

export interface MismatchedParcel {
  code: string;
  karigarId: string;
  karigarName: string;
  stoppedAt: Date | null;
  gapUnits: number;
  pieces: number;
  measuredUnits: number;
  expectedUnits: number;
}

interface MismatchRow {
  code: string;
  karigar_id: string;
  karigar_name: string;
  stopped_at: Date | null;
  gap_net_units: string | null;
  pieces: number;
  measured: string;
  expected: string;
}

/**
 * Stopped parcels with a mismatch verdict, no resolution and no open problem of their own (the
 * `not exists` test of readRailBadges), by stop time then code. Measured is the net of the
 * non-scrapped pieces, expected the net of the weighings, as readVerdict sums them.
 */
export async function listMismatchedParcels(client: Queryable, shop: ShopContext): Promise<MismatchedParcel[]> {
  const { rows } = await client.query<MismatchRow>(
    `select pa.code, pa.karigar_id, k.name as karigar_name, coalesce(pa.stopped_at, pa.evaluated_at, pa.arrived_at) as stopped_at,
            pa.gap_net_units::text as gap_net_units,
            (select count(*)::int from pieces x
              where x.shop_id = pa.shop_id and x.parcel_id = pa.id and x.status <> 'scrapped') as pieces,
            coalesce((select sum(x.gross_units - x.stone_units) from pieces x
                       where x.shop_id = pa.shop_id and x.parcel_id = pa.id and x.status <> 'scrapped'), 0)::text as measured,
            coalesce((select sum(w.gross_units - w.stone_units) from parcel_weighings w
                       where w.shop_id = pa.shop_id and w.parcel_id = pa.id), 0)::text as expected
       from parcels pa
       join karigars k on k.shop_id = pa.shop_id and k.id = pa.karigar_id
      where pa.shop_id = $1 and pa.status = 'stopped' and pa.resolution is null and pa.verdict = 'mismatch'
        and not exists (select 1 from problems pr
                         where pr.shop_id = $1 and pr.status = 'open' and pr.target_kind = 'parcel' and pr.parcel_id = pa.id)
      order by stopped_at nulls last, pa.code`,
    [shop.shopId],
  );
  return rows.map((r) => ({
    code: r.code,
    karigarId: r.karigar_id,
    karigarName: r.karigar_name,
    stoppedAt: r.stopped_at,
    gapUnits: Number(r.gap_net_units ?? 0),
    pieces: r.pieces,
    measuredUnits: Number(r.measured),
    expectedUnits: Number(r.expected),
  }));
}

/**
 * The absolute gaps of each karigar's last six released parcels, newest release first (the
 * window of karigars/scorecard.ts), by karigar uuid.
 */
export async function recentGapsByKarigar(client: Queryable, shop: ShopContext, karigarIds: readonly string[]): Promise<Map<string, number[]>> {
  const gaps = new Map<string, number[]>(karigarIds.map((id) => [id, []]));
  if (karigarIds.length === 0) return gaps;
  const { rows } = await client.query<{ karigar_id: string; gap: string }>(
    `select karigar_id, gap::text as gap from (
       select p.karigar_id, abs(p.gap_net_units) as gap,
              row_number() over (partition by p.karigar_id order by p.released_at desc nulls last, p.id desc) as rn
         from parcels p
        where p.shop_id = $1 and p.karigar_id = any($2::uuid[]) and p.status = 'released' and p.gap_net_units is not null
     ) t where rn <= $3::int order by karigar_id, rn`,
    [shop.shopId, karigarIds, LAST_GAPS],
  );
  for (const row of rows) gaps.get(row.karigar_id)?.push(Number(row.gap));
  return gaps;
}

export interface OpenProblem {
  code: string;
  targetKind: ProblemTargetKind;
  targetId: string;
  text: string;
  raisedByName: string | null;
  raisedByRole: 'owner' | 'staff' | 'karigar' | null;
  raisedAt: Date | null;
  /** The job's agreed date (confirmed, else due); null for a parcel or piece. */
  agreedDate: Date | null;
  /** The karigar of a job problem. */
  karigarCode: string | null;
}

interface ProblemRow {
  code: string;
  target_kind: ProblemTargetKind;
  target_id: string;
  text: string | null;
  raised_by_name: string | null;
  raised_by_role: OpenProblem['raisedByRole'];
  raised_at: Date | null;
  agreed_date: Date | null;
  karigar_code: string | null;
}

/** Every open problem, oldest raised first, joined as problems/list-open-problems.ts does. */
export async function listOpenProblemRows(client: Queryable, shop: ShopContext): Promise<OpenProblem[]> {
  const { rows } = await client.query<ProblemRow>(
    `select p.code, p.target_kind, coalesce(pa.code, j.code, pi.tag_no) as target_id, p.text, p.raised_by_name,
            p.raised_by_role, p.raised_at, coalesce(j.confirmed_date, j.due_date) as agreed_date, k.code as karigar_code
       from problems p
       left join parcels pa on pa.shop_id = p.shop_id and pa.id = p.parcel_id
       left join karigar_jobs j on j.shop_id = p.shop_id and j.id = p.job_id
       left join karigars k on k.shop_id = j.shop_id and k.id = j.karigar_id
       left join pieces pi on pi.shop_id = p.shop_id and pi.id = p.piece_id
      where p.shop_id = $1 and p.status = 'open'
      order by p.raised_at nulls last, p.code`,
    [shop.shopId],
  );
  return rows.map((r) => ({
    code: r.code,
    targetKind: r.target_kind,
    targetId: r.target_id,
    text: r.text ?? '',
    raisedByName: r.raised_by_name,
    raisedByRole: r.raised_by_role,
    raisedAt: r.raised_at,
    agreedDate: r.agreed_date,
    karigarCode: r.karigar_code,
  }));
}

export interface OpenEdits {
  total: number;
  /** The oldest few, as the card names them. */
  named: { proposedBy: string; tagNo: string; field: EditableField; deltaUnits: number | null }[];
}

/** The open edit proposals (proposed or token sent): their count and the oldest three (reading 5). */
export async function readOpenEdits(client: Queryable, shop: ShopContext): Promise<OpenEdits> {
  const { rows } = await client.query<{ n: number }>(
    'select count(*)::int as n from piece_edits where shop_id = $1 and status = any($2::text[])',
    [shop.shopId, OPEN_EDIT_STATUSES],
  );
  const total = rows[0].n;
  if (total === 0) return { total, named: [] };
  const page = await pageOfEdits(client, shop, {
    where: 'e.status = any($2::text[])',
    params: [OPEN_EDIT_STATUSES],
    sortColumn: 'proposed_at',
    direction: 'asc',
    pageSize: EDITS_CARD_NAMED,
  });
  return {
    total,
    named: page.items.map((item) => {
      const weight = item.field === 'grossG' || item.field === 'stoneG';
      const before = weight ? gramsToUnits(item.from) : null;
      const after = weight ? gramsToUnits(item.to) : null;
      return {
        proposedBy: item.proposedBy.name,
        tagNo: item.tagNo,
        field: item.field,
        deltaUnits: before?.ok && after?.ok ? after.units - before.units : null,
      };
    }),
  };
}
export interface HeldApproval {
  code: string;
  heldCount: number;
  /** When the oldest held line was weighed. */
  oldestHeldAt: Date;
  /** Tag numbers of the held lines, oldest held first. */
  tags: string[];
}
/** Memos on approval with at least one held line (a return at a different weight), oldest held first, then code. */
export async function listHeldApprovals(client: Queryable, shop: ShopContext): Promise<HeldApproval[]> {
  const { rows } = await client.query<{ code: string; held_count: number; oldest_held_at: Date; tags: string[] }>(
    `select a.code, count(*)::int as held_count, min(ap.held_at) as oldest_held_at,
            array_agg(p.tag_no order by ap.held_at, ap.position) as tags
       from approvals a
       join approval_pieces ap on ap.shop_id = a.shop_id and ap.approval_id = a.id and ap.status = 'held'
       join pieces p on p.shop_id = ap.shop_id and p.id = ap.piece_id
      where a.shop_id = $1
      group by a.id, a.code
      order by min(ap.held_at), a.code`,
    [shop.shopId],
  );
  return rows.map((r) => ({ code: r.code, heldCount: r.held_count, oldestHeldAt: r.oldest_held_at, tags: r.tags }));
}
export interface OverdueApproval {
  code: string;
  /** Shop date YYYY-MM-DD. */
  dueDate: string;
  /** Lines still out or held. */
  openLines: number;
}
/** Open memos past their due date (before `today`, a shop date) with a line out or held, most overdue first, then code. */
export async function listOverdueApprovals(client: Queryable, shop: ShopContext, today: string): Promise<OverdueApproval[]> {
  const { rows } = await client.query<{ code: string; due_date: string; open_lines: number }>(
    `select a.code, a.due_date::text as due_date, count(*)::int as open_lines
       from approvals a
       join approval_pieces ap on ap.shop_id = a.shop_id and ap.approval_id = a.id and ap.status in ('out', 'held')
      where a.shop_id = $1 and a.status = 'open' and a.due_date < $2::date
      group by a.id, a.code, a.due_date
      order by a.due_date, a.code`,
    [shop.shopId, today],
  );
  return rows.map((r) => ({ code: r.code, dueDate: r.due_date, openLines: r.open_lines }));
}
