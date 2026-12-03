/**
 * The three statements behind Read Today cards (EP-31-S1): parcels that are stopped or open, open
 * problems on jobs and pieces, and the leads whose SLA clock is running. Each is scoped by the
 * shop and returns rows only; the words and the order are shared rules. No money field.
 */
import type { LeadState } from '@goldsmith/shared';
import type pg from 'pg';
type Queryable = pg.Pool | pg.PoolClient;
export interface ParcelRow {
  code: string;
  status: 'open' | 'stopped';
  verdict: string;
  gap_net_units: string | null;
  stopped_at: Date | null;
  arrived_at: Date | null;
  karigar_name: string;
  weighings: number;
  tagged: number;
  expected: number;
  held_back: number;
  has_problem: boolean;
}
/**
 * Open parcels, and stopped parcels with no resolution. Tagged and expected are counts of pieces
 * and manifest items as in list-parcels; held back is the parcel's pieces that are not scrapped.
 * `has_problem` is the same open-problem test as the rail badge's mismatched parcels.
 */
export async function todayParcels(client: Queryable, shopId: string): Promise<ParcelRow[]> {
  const { rows } = await client.query<ParcelRow>(
    `select p.code, p.status, p.verdict, p.gap_net_units::text as gap_net_units, p.stopped_at, p.arrived_at,
            k.name as karigar_name,
            (select count(*)::int from parcel_weighings w where w.shop_id = p.shop_id and w.parcel_id = p.id) as weighings,
            (select count(*)::int from pieces x where x.shop_id = p.shop_id and x.parcel_id = p.id) as tagged,
            (select coalesce(sum(r.item_count), 0)::int from parcel_manifest_rows r
              where r.shop_id = p.shop_id and r.parcel_id = p.id) as expected,
            (select count(*)::int from pieces x
              where x.shop_id = p.shop_id and x.parcel_id = p.id and x.status <> 'scrapped') as held_back,
            exists (select 1 from problems pr
                     where pr.shop_id = p.shop_id and pr.status = 'open' and pr.target_kind = 'parcel'
                       and pr.parcel_id = p.id) as has_problem
       from parcels p
       join karigars k on k.shop_id = p.shop_id and k.id = p.karigar_id
      where p.shop_id = $1 and (p.status = 'open' or (p.status = 'stopped' and p.resolution is null))`,
    [shopId],
  );
  return rows;
}
export interface ProblemRow {
  code: string;
  target_kind: 'job' | 'piece';
  target_id: string;
  text: string | null;
  raised_by_name: string | null;
  raised_at: Date;
}
/** Open problems on jobs and pieces, for staff and owner alike (a parcel's problem is its parcel card). */
export async function todayProblems(client: Queryable, shopId: string): Promise<ProblemRow[]> {
  const { rows } = await client.query<ProblemRow>(
    `select p.code, p.target_kind, coalesce(j.code, pi.tag_no) as target_id, p.text, p.raised_by_name, p.raised_at
       from problems p
       left join karigar_jobs j on j.shop_id = p.shop_id and j.id = p.job_id
       left join pieces pi on pi.shop_id = p.shop_id and pi.id = p.piece_id
      where p.shop_id = $1 and p.status = 'open' and p.target_kind in ('job', 'piece') and p.raised_at is not null`,
    [shopId],
  );
  return rows;
}
export interface LeadRow {
  code: string;
  title: string | null;
  customer_name: string | null;
  state: LeadState;
  arrived_at: Date;
}
/** Leads whose SLA clock runs (`needs_glance`, `opened`): the others are never near or past the limit. */
export async function todayLeads(client: Queryable, shopId: string): Promise<LeadRow[]> {
  const { rows } = await client.query<LeadRow>(
    `select code, title, customer_name, state, arrived_at from leads
      where shop_id = $1 and state in ('needs_glance', 'opened') and arrived_at is not null`,
    [shopId],
  );
  return rows;
}
