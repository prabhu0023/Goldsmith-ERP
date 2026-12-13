/**
 * Set-up for the EP-30 route tests: leads with lines, in-stock pieces with a kind, make jobs, and
 * reads of a line, a piece and the line audit entries, on the leads harness.
 */
import type pg from 'pg';
import { addKarigar, addPiece, type TestShop } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addLeadRow } from './lead-test-helpers.js';
type H = { pool: pg.Pool; shop: TestShop; userId: string };
export interface LineSpec {
  name: string;
  qty?: number;
  weight?: number | null;
}
/** A lead with lines in `state`, as the intake would leave it; returns its uuid. */
export async function addLineLead(h: H, code: string, lines: LineSpec[], state = 'opened', takenBy: string | null = null): Promise<string> {
  const id = await addLeadRow(h, { code, state, takenBy, arrivedAt: new Date(SERVER_NOW.getTime() - 3600_000) });
  for (const [position, line] of lines.entries()) {
    await h.pool.query(
      `insert into lead_items (shop_id, lead_id, position, name, qty, approx_weight_units) values ($1, $2, $3, $4, $5, $6)`,
      [h.shop.shopId, id, position, line.name, line.qty ?? 1, line.weight === undefined ? null : line.weight],
    );
  }
  return id;
}
/** An in-stock piece (48.65 g gross) with a kind; returns its id. */
export async function addKindPiece(h: H, tag: string, kind = 'Kundan Choker', status = 'in_stock'): Promise<string> {
  const id = await addPiece(h.pool, h.shop, tag);
  await h.pool.query(
    `update pieces set kind = $2, status = $3, prev_status = case when $3 = 'stopped' then 'in_stock' end,
            in_stock_at = '2026-11-01T05:00:00Z' where id = $1`,
    [id, kind, status],
  );
  return id;
}
export interface LineState {
  route_kind: string | null;
  route_piece_id: string | null;
  route_job_id: string | null;
  routed_at: Date | null;
  routed_by: string | null;
  version: number;
}
export async function lineState(h: H, code: string, lineNo: number): Promise<LineState> {
  const { rows } = await h.pool.query<LineState>(
    `select i.route_kind, i.route_piece_id, i.route_job_id, i.routed_at, i.routed_by, i.version
       from lead_items i join leads l on l.id = i.lead_id
      where l.shop_id = $1 and l.code = $2 and i.position = $3`,
    [h.shop.shopId, code, lineNo],
  );
  return rows[0];
}
/** Route a line straight in the table, as an earlier operation would have left it. */
export async function routeLineToPiece(h: H, code: string, lineNo: number, pieceId: string): Promise<void> {
  await h.pool.query(
    `update lead_items set route_kind = 'stock', route_piece_id = $4, routed_at = $5, routed_by = $6
      where shop_id = $1 and position = $3 and lead_id = (select id from leads where shop_id = $1 and code = $2)`,
    [h.shop.shopId, code, lineNo, pieceId, SERVER_NOW, h.userId],
  );
  await h.pool.query(
    `insert into lead_item_pieces (shop_id, lead_item_id, piece_id, position, linked_at, linked_by)
     select i.shop_id, i.id, $4, coalesce((select max(position) + 1 from lead_item_pieces where lead_item_id = i.id), 0), $5, $6
       from lead_items i where i.shop_id = $1 and i.position = $3 and i.lead_id = (select id from leads where shop_id = $1 and code = $2)`,
    [h.shop.shopId, code, lineNo, pieceId, SERVER_NOW, h.userId],
  );
}
/** Route a line to a new make job straight in the table; returns the job id. */
export async function routeLineToJob(h: H, code: string, lineNo: number, jobCode: string): Promise<string> {
  const karigarId = await addKarigar(h.pool, h.shop, `KG-${jobCode.slice(-3)}`);
  const job = (
    await h.pool.query<{ id: string }>(
      `insert into karigar_jobs (shop_id, code, karigar_id, status, target_gross_units, target_net_units, tolerance_units, gold_issued_units)
       values ($1, $2, $3, 'sent', 845000, 784000, 5000, 800000) returning id`,
      [h.shop.shopId, jobCode, karigarId],
    )
  ).rows[0].id;
  await h.pool.query(
    `update lead_items set route_kind = 'make', route_job_id = $4, routed_at = $5, routed_by = $6
      where shop_id = $1 and position = $3 and lead_id = (select id from leads where shop_id = $1 and code = $2)`,
    [h.shop.shopId, code, lineNo, job, SERVER_NOW, h.userId],
  );
  return job;
}
export async function pieceSnapshot(h: H, tag: string): Promise<{ status: string; version: number }> {
  const { rows } = await h.pool.query<{ status: string; version: number }>(
    'select status, version from pieces where shop_id = $1 and tag_no = $2',
    [h.shop.shopId, tag],
  );
  return rows[0];
}
export const LINE_KINDS = ['line_linked_stock', 'line_unlinked', 'line_routed_make'];
/** The three line audit entries about lead `code`, oldest first. */
export async function lineAudit(h: H, code: string): Promise<Array<Record<string, unknown>>> {
  const { rows } = await h.pool.query(
    `select kind, actor_id, actor_name, actor_role, at, entity_type, entity_id, reference, detail, before_value, after_value
       from audit_entries where shop_id = $1 and entity_id = $2 and kind = any($3::text[]) order by at, id`,
    [h.shop.shopId, code, LINE_KINDS],
  );
  return rows;
}
/** The id of a piece event written for any piece (a link must write none). */
export async function pieceEventCount(h: H): Promise<number> {
  const { rows } = await h.pool.query<{ n: number }>(
    `select count(*)::int as n from outbox_events where shop_id = $1 and entity_type = 'piece'`,
    [h.shop.shopId],
  );
  return rows[0].n;
}
export const refusedWith = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });
export const NOT_FOUND = (entity: string, code: string) => ({
  status: 404,
  body: { code: 'not_found', message: `${entity} ${code} was not found.` },
});
