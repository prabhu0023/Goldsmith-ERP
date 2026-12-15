/**
 * Read Lead Routing (EP-30-S3, S6, S8): one lead with each line's route, for the convert screen.
 * A stock line names its linked piece with weights as four-decimal gram strings (from integer
 * units) and `gone`, derived here at read time from the piece's status (sold or scrapped; a
 * stopped piece is not gone). A make line names its job and karigar. No money field exists. An
 * unknown or other shop's lead is not_found; the read takes no lock. A stock line lists all its
 * pieces in link order (`pieces`, each with the stock-out that sold it for this lead, else null);
 * `piece` is the first. The lead carries `fulfilment` and `soldLineCount`.
 */
import {
  type contract,
  type JourneyStep,
  LEAD_ROUTE_MESSAGES,
  type OperationResult,
  pieceGone,
  shopDate,
  stockLineSteps,
  unitsToGrams,
  type WorkOrderFacts,
  workOrderSteps,
} from '@goldsmith/shared';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { Handler } from '../pipeline/registry.js';
import { leadRouteFacts, loadLead } from './lead-store.js';
type LineRoute = OperationResult<'readLeadRouting'>['lead']['lines'][number]['route'];
interface LineRow {
  position: number;
  name: string | null;
  style: string | null;
  qty: number | null;
  approx_weight_units: string | null;
  route_kind: 'stock' | 'make' | null;
  routed_at: Date | null;
  routed_by_name: string | null;
  tag_no: string | null;
  piece_name: string | null;
  piece_kind: string | null;
  gross_units: string | null;
  stone_units: string | null;
  piece_status: 'draft' | 'with_owner' | 'stopped' | 'in_stock' | 'on_approval' | 'billed' | 'scrapped' | null;
  job_code: string | null;
  job_status: string | null;
  karigar_name: string | null;
  job_title: string | null;
  job_due_date: Date | null;
  job_confirmed_date: Date | null;
  job_gold_issued_units: string | null;
  job_id: string | null;
  job_sent_at: Date | null;
  job_handed_over_at: Date | null;
  job_stopped: boolean | null;
  job_cancelled_at: Date | null;
  piece_sold_at: Date | null;
}

interface LinkedRow {
  line_no: number;
  tag_no: string;
  name: string | null;
  kind: string | null;
  gross_units: string;
  stone_units: string;
  status: 'draft' | 'with_owner' | 'stopped' | 'in_stock' | 'on_approval' | 'billed' | 'scrapped';
  sold_on: string | null;
}
/** The work order's own facts that the step list needs: audit times, its parcel and its pieces. */
interface JobExtras {
  acceptedAt: Date | null;
  onBenchAt: Date | null;
  readyAt: Date | null;
  parcel: { code: string; stage: number; status: 'open' | 'stopped' | 'released'; released_at: Date | null } | null;
  pieces: { total: number; inStock: number; sold: number; firstInStockAt: Date | null; lastSoldAt: Date | null };
}
const iso = (d: Date | null): string | null => (d === null ? null : d.toISOString());
const AUDIT_STEP = { job_accepted: 'acceptedAt', job_started: 'onBenchAt', job_marked_ready: 'readyAt' } as const;

/** Per job id: when the karigar steps happened (from the audit log), its parcel, and its pieces by state. */
async function jobExtras(tx: Tx, shopId: string, jobs: { id: string; code: string }[]): Promise<Map<string, JobExtras>> {
  const out = new Map<string, JobExtras>();
  if (jobs.length === 0) return out;
  for (const j of jobs) {
    out.set(j.id, { acceptedAt: null, onBenchAt: null, readyAt: null, parcel: null, pieces: { total: 0, inStock: 0, sold: 0, firstInStockAt: null, lastSoldAt: null } });
  }
  const byCode = new Map(jobs.map((j) => [j.code, j.id]));
  const audit = await tx.client.query<{ entity_id: string; kind: keyof typeof AUDIT_STEP; at: Date }>(
    `select entity_id, kind, max(at) as at from audit_entries
      where shop_id = $1 and entity_id = any($2::text[]) and kind = any($3::text[]) group by entity_id, kind`,
    [shopId, jobs.map((j) => j.code), Object.keys(AUDIT_STEP)],
  );
  for (const row of audit.rows) {
    const id = byCode.get(row.entity_id);
    if (id !== undefined) (out.get(id) as JobExtras)[AUDIT_STEP[row.kind]] = row.at;
  }
  const parcels = await tx.client.query<{ job_id: string; code: string; stage: number; status: 'open' | 'stopped' | 'released'; released_at: Date | null }>(
    `select j.id as job_id, pa.code, pa.stage, pa.status, pa.released_at
       from karigar_jobs j join parcels pa on pa.shop_id = j.shop_id and pa.id = j.parcel_id
      where j.shop_id = $1 and j.id = any($2::uuid[])`,
    [shopId, jobs.map((j) => j.id)],
  );
  for (const row of parcels.rows) (out.get(row.job_id) as JobExtras).parcel = row;
  const pieces = await tx.client.query<{ job_id: string; total: string; in_stock: string; sold: string; first_in_stock: Date | null; last_sold: Date | null }>(
    `select job_id, count(*) as total, count(*) filter (where status = 'in_stock') as in_stock,
            count(*) filter (where status = 'billed') as sold, min(in_stock_at) as first_in_stock, max(sold_at) as last_sold
       from pieces where shop_id = $1 and job_id = any($2::uuid[]) and status <> 'scrapped' group by job_id`,
    [shopId, jobs.map((j) => j.id)],
  );
  for (const row of pieces.rows) {
    (out.get(row.job_id) as JobExtras).pieces = {
      total: Number(row.total),
      inStock: Number(row.in_stock),
      sold: Number(row.sold),
      firstInStockAt: row.first_in_stock,
      lastSoldAt: row.last_sold,
    };
  }
  return out;
}
export const readLeadRouting: Handler<typeof contract.readLeadRouting> = async (tx, ctx, input) => {
  const lead = await loadLead(tx.client, ctx.shop, input.leadId);
  const neededBy = (
    await tx.client.query<{ needed_by: Date | null }>('select needed_by from leads where shop_id = $1 and id = $2', [
      ctx.shop.shopId,
      lead.id,
    ])
  ).rows[0].needed_by;
  const { rows } = await tx.client.query<LineRow>(
    `select i.position, i.name, i.style, i.qty, i.approx_weight_units::text as approx_weight_units, i.route_kind, i.routed_at,
            ru.name as routed_by_name, p.tag_no, p.name as piece_name, p.kind as piece_kind,
            p.gross_units::text as gross_units, p.stone_units::text as stone_units, p.status as piece_status,
            j.code as job_code, j.status as job_status, k.name as karigar_name, j.title as job_title,
            j.due_date as job_due_date, j.confirmed_date as job_confirmed_date, j.gold_issued_units::text as job_gold_issued_units,
            j.id as job_id, j.sent_at as job_sent_at, j.handed_over_at as job_handed_over_at, j.stopped as job_stopped,
            j.cancelled_at as job_cancelled_at, p.sold_at as piece_sold_at
       from lead_items i
       left join users ru on ru.shop_id = i.shop_id and ru.id = i.routed_by
       left join pieces p on p.shop_id = i.shop_id and p.id = i.route_piece_id
       left join karigar_jobs j on j.shop_id = i.shop_id and j.id = i.route_job_id
       left join karigars k on k.shop_id = j.shop_id and k.id = j.karigar_id
      where i.shop_id = $1 and i.lead_id = $2
      order by i.position`,
    [ctx.shop.shopId, lead.id],
  );
  const linked = await tx.client.query<LinkedRow>(
    `select i.position as line_no, p.tag_no, p.name, p.kind, p.gross_units::text as gross_units, p.stone_units::text as stone_units,
            p.status, so.code as sold_on
       from lead_items i
       join lead_item_pieces lp on lp.shop_id = i.shop_id and lp.lead_item_id = i.id
       join pieces p on p.shop_id = lp.shop_id and p.id = lp.piece_id
       left join stock_out_pieces sp on sp.shop_id = p.shop_id and sp.piece_id = p.id
       left join stock_outs so on so.shop_id = sp.shop_id and so.id = sp.stock_out_id and so.lead_id = i.lead_id
      where i.shop_id = $1 and i.lead_id = $2
      order by i.position, lp.position`,
    [ctx.shop.shopId, lead.id],
  );
  const soldOn = (row: LinkedRow) => row.sold_on;
  const piecesOf = (lineNo: number) =>
    linked.rows
      .filter((r) => r.line_no === lineNo)
      .map((r) => {
        const gross = Number(r.gross_units);
        return {
          tagNo: r.tag_no,
          name: r.name ?? '',
          kind: r.kind,
          grossG: unitsToGrams(gross),
          pureGoldG: unitsToGrams(gross - Number(r.stone_units)),
          status: r.status,
          gone: pieceGone(r.status),
          soldOn: soldOn(r),
          soldElsewhere: r.status === 'billed' && r.sold_on === null,
          notice: r.status === 'billed' && r.sold_on === null ? LEAD_ROUTE_MESSAGES.soldElsewhere(r.tag_no) : null,
        };
      });
  /** The sale facts of the line's first piece, which `piece` names. */
  const firstLinked = (lineNo: number) => {
    const first = piecesOf(lineNo)[0];
    return first ? { soldOn: first.soldOn, soldElsewhere: first.soldElsewhere, notice: first.notice } : undefined;
  };
  const facts = await leadRouteFacts(tx.client, ctx.shop, lead.id);
  const extras = await jobExtras(
    tx,
    ctx.shop.shopId,
    rows.flatMap((row) => (row.route_kind === 'make' && row.job_id !== null && row.job_code !== null ? [{ id: row.job_id, code: row.job_code }] : [])),
  );
  const lines = rows.map((row) => {
    const routedAt = row.routed_at?.toISOString() ?? null;
    let route: LineRoute = null;
    if (row.route_kind === 'stock' && row.tag_no !== null && row.piece_status !== null) {
      const gross = Number(row.gross_units);
      route = {
        kind: 'stock',
        routedAt,
        routedByName: row.routed_by_name,
        pieces: piecesOf(row.position),
        piece: {
          tagNo: row.tag_no,
          name: row.piece_name ?? '',
          kind: row.piece_kind,
          grossG: unitsToGrams(gross),
          pureGoldG: unitsToGrams(gross - Number(row.stone_units)),
          status: row.piece_status,
          gone: pieceGone(row.piece_status),
          ...(firstLinked(row.position) ?? { soldOn: null, soldElsewhere: false, notice: null }),
        },
        steps: stockLineSteps({ routedAt, tagNo: row.tag_no, status: row.piece_status, soldAt: iso(row.piece_sold_at) }),
      };
    } else if (row.route_kind === 'make' && row.job_code !== null) {
      const agreed = row.job_confirmed_date ?? row.job_due_date;
      const extra = extras.get(row.job_id ?? '') as JobExtras;
      const steps: JourneyStep[] = workOrderSteps(factsOf(row, extra, agreed));
      route = {
        kind: 'make',
        routedAt,
        routedByName: row.routed_by_name,
        steps,
        job: {
          jobId: row.job_code,
          status: row.job_status ?? '',
          karigarName: row.karigar_name,
          title: row.job_title,
          agreedDate: agreed === null ? null : shopDate(agreed.getTime()),
          goldIssuedG: unitsToGrams(Number(row.job_gold_issued_units ?? 0)),
        },
      };
    }
    return {
      lineNo: row.position,
      name: row.name,
      style: row.style,
      qty: row.qty,
      approxWeightG: row.approx_weight_units === null ? null : unitsToGrams(Number(row.approx_weight_units)),
      route,
    };
  });
  return {
    ok: true,
    lead: {
      leadId: lead.code,
      title: lead.title ?? lead.customer_name ?? lead.code,
      customerName: lead.customer_name,
      neededBy: neededBy === null ? null : shopDate(neededBy.getTime()),
      state: lead.state,
      version: lead.version,
      lineCount: lines.length,
      routedCount: lines.filter((line) => line.route !== null).length,
      fulfilment: facts.stockLines > 0 ? (facts.makeLines > 0 ? 'mixed' : 'stock') : facts.makeLines > 0 ? 'make' : null,
      soldLineCount: facts.soldLines,
      lines,
    },
  };
};

function factsOf(row: LineRow, extra: JobExtras, agreed: Date | null): WorkOrderFacts {
  return {
    status: (row.job_status ?? 'sent') as WorkOrderFacts['status'],
    stopped: row.job_stopped === true,
    cancelledAt: iso(row.job_cancelled_at),
    sentAt: iso(row.job_sent_at ?? row.routed_at),
    acceptedAt: iso(extra.acceptedAt),
    agreedDate: agreed === null ? null : shopDate(agreed.getTime()),
    onBenchAt: iso(extra.onBenchAt),
    readyAt: iso(extra.readyAt),
    handedOverAt: iso(row.job_handed_over_at),
    parcel: extra.parcel
      ? { code: extra.parcel.code, stage: extra.parcel.stage as 1 | 2 | 3, status: extra.parcel.status, releasedAt: iso(extra.parcel.released_at) }
      : null,
    pieces: { ...extra.pieces, firstInStockAt: iso(extra.pieces.firstInStockAt), lastSoldAt: iso(extra.pieces.lastSoldAt) },
  };
}
