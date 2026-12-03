/**
 * Read Lead Routing (EP-30-S3, S6, S8): one lead with each line's route, for the convert screen.
 * A stock line names its linked piece with weights as four-decimal gram strings (from integer
 * units) and `gone`, derived here at read time from the piece's status (sold or scrapped; a
 * stopped piece is not gone). A make line names its job and karigar. No money field exists. An
 * unknown or other shop's lead is not_found; the read takes no lock.
 */
import { type contract, type OperationResult, pieceGone, shopDate, unitsToGrams } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { loadLead } from './lead-store.js';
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
  piece_status: 'draft' | 'with_owner' | 'stopped' | 'in_stock' | 'billed' | 'scrapped' | null;
  job_code: string | null;
  job_status: string | null;
  karigar_name: string | null;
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
            j.code as job_code, j.status as job_status, k.name as karigar_name
       from lead_items i
       left join users ru on ru.shop_id = i.shop_id and ru.id = i.routed_by
       left join pieces p on p.shop_id = i.shop_id and p.id = i.route_piece_id
       left join karigar_jobs j on j.shop_id = i.shop_id and j.id = i.route_job_id
       left join karigars k on k.shop_id = j.shop_id and k.id = j.karigar_id
      where i.shop_id = $1 and i.lead_id = $2
      order by i.position`,
    [ctx.shop.shopId, lead.id],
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
        piece: {
          tagNo: row.tag_no,
          name: row.piece_name ?? '',
          kind: row.piece_kind,
          grossG: unitsToGrams(gross),
          pureGoldG: unitsToGrams(gross - Number(row.stone_units)),
          status: row.piece_status,
          gone: pieceGone(row.piece_status),
        },
      };
    } else if (row.route_kind === 'make' && row.job_code !== null) {
      route = {
        kind: 'make',
        routedAt,
        routedByName: row.routed_by_name,
        job: { jobId: row.job_code, status: row.job_status ?? '', karigarName: row.karigar_name },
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
      lines,
    },
  };
};
