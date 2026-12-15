/**
 * Helpers for the on-approval tests: the production app on the leads harness (Rajesh Verma staff,
 * Deepak Rao staff, Sanjay Seth owner, a karigar), the scales SC-BENCH (step 0.0001 g) and SC-PLAT
 * (step 0.01 g) and a retired SC-OLD, one customer, and in-stock pieces with the stock defaults
 * (gross 48.6500 g = 486500 units, stones 7.0600 g). The server clock is SERVER_NOW, so the shop
 * date is 2026-11-21 and the first memo is APR-2026-001.
 */
import { APPROVAL_MESSAGES } from '@goldsmith/shared';
import { addCustomer } from '../customers/customer-test-helpers.js';
import { type LeadsHarness, startLeadsHarness } from '../leads/lead-test-helpers.js';
import { addScale } from '../scales/scale-test-helpers.js';
import { addStockPiece } from '../stock/stock-test-helpers.js';
import type { HarnessOptions } from '../support/api-harness.js';
export const DUE = '2026-12-20';
export const GROSS_UNITS = 486_500;
export const STONE_UNITS = 70_600;
export interface ApprovalHarness extends LeadsHarness {
  customer: string;
  scales: Record<'SC-BENCH' | 'SC-PLAT' | 'SC-OLD', string>;
}
export async function startApprovalHarness(options: HarnessOptions = {}): Promise<ApprovalHarness> {
  const h = await startLeadsHarness(options);
  const scales = {
    'SC-BENCH': await addScale(h, 'SC-BENCH', 'Bench balance', 1, 6_000_000),
    'SC-PLAT': await addScale(h, 'SC-PLAT', 'Platform scale', 100, 300_000_000),
    'SC-OLD': await addScale(h, 'SC-OLD', 'Old balance', 10, 2_000_000, 'retired'),
  };
  const { code } = await addCustomer(h, { name: 'Meera Iyer', phone: '+91 98840 21107' });
  return Object.assign(h, { customer: code, scales });
}
/** In-stock pieces with the stock defaults. */
export async function stockTags(h: LeadsHarness, ...tags: string[]): Promise<void> {
  for (const tagNo of tags) await addStockPiece(h.pool, h.shop, { tagNo, name: `Piece ${tagNo}`, purity: '22K' });
}
/** Send `tags` out on approval as Rajesh; the answer of createApproval. */
export const sendOut = (h: ApprovalHarness, tagNos: string[], extra: Record<string, unknown> = {}) =>
  h.asStaff('createApproval', { customerId: h.customer, dueDate: DUE, tagNos, ...extra });
/** Weigh a piece back in as Rajesh; `gross` is the four-decimal grams text. */
export const giveBack = (h: ApprovalHarness, approvalId: string, tagNo: string, grossG: string, scaleId = 'SC-BENCH') =>
  h.asStaff('returnApprovalPiece', { approvalId, tagNo, grossG, scaleId });
export const TAG_GROSS = '48.6500';
/** A sale of memo pieces. */
export const sellFromMemo = (h: ApprovalHarness, approvalId: string, tagNos: string[], extra: Record<string, unknown> = {}) =>
  h.asStaff('stockOut', { tagNos, reference: 'REF-1', invoiceNo: 'INV-2026-1001', approvalId, ...extra });
export const refusedWith = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });
export { APPROVAL_MESSAGES };
export interface LineView {
  tag_no: string;
  position: number;
  status: string;
  held_gross_units: number | null;
  held_gap_units: number | null;
  decision: string | null;
  decision_note: string | null;
  stock_out_code: string | null;
  returned_at: Date | null;
}
/** The lines of a memo in order. */
export async function lineRows(h: LeadsHarness, code: string): Promise<LineView[]> {
  const { rows } = await h.pool.query<LineView>(
    `select p.tag_no, ap.position, ap.status, ap.held_gross_units::int as held_gross_units, ap.held_gap_units::int as held_gap_units,
            ap.decision, ap.decision_note, so.code as stock_out_code, ap.returned_at
       from approval_pieces ap
       join approvals a on a.id = ap.approval_id
       join pieces p on p.id = ap.piece_id
       left join stock_outs so on so.id = ap.stock_out_id
      where a.shop_id = $1 and a.code = $2 order by ap.position`,
    [h.shop.shopId, code],
  );
  return rows;
}
export async function memoRow(h: LeadsHarness, code: string) {
  const { rows } = await h.pool.query<{ status: string; closed_at: Date | null; due_date: string; lead_id: string | null; note: string | null }>(
    `select status, closed_at, due_date::text as due_date, lead_id::text as lead_id, note from approvals where shop_id = $1 and code = $2`,
    [h.shop.shopId, code],
  );
  return rows[0];
}
export async function memoCount(h: LeadsHarness): Promise<number> {
  return Number((await h.pool.query('select count(*) from approvals where shop_id = $1', [h.shop.shopId])).rows[0].count);
}
export async function auditCount(h: LeadsHarness, kind?: string): Promise<number> {
  return Number(
    (await h.pool.query('select count(*) from audit_entries where shop_id = $1 and ($2::text is null or kind = $2)', [h.shop.shopId, kind ?? null]))
      .rows[0].count,
  );
}
export async function auditEntries(h: LeadsHarness, kind: string) {
  const { rows } = await h.pool.query<{
    entity_type: string;
    entity_id: string;
    reference: string | null;
    summary: string;
    detail: string | null;
    reason: string | null;
    actor_name: string;
    before_value: Record<string, unknown> | null;
    after_value: Record<string, unknown> | null;
  }>(
    `select entity_type, entity_id, reference, summary, detail, reason, actor_name, before_value, after_value
       from audit_entries where shop_id = $1 and kind = $2 order by at, id`,
    [h.shop.shopId, kind],
  );
  return rows;
}
/** Every stock-out of the shop by code, with its tags in sale order. */
export async function stockOutRows(h: LeadsHarness) {
  const { rows } = await h.pool.query<{ code: string; tags: string[] }>(
    `select s.code, coalesce(array_agg(p.tag_no order by sp.position) filter (where p.id is not null), '{}') as tags
       from stock_outs s
       left join stock_out_pieces sp on sp.stock_out_id = s.id
       left join pieces p on p.id = sp.piece_id
      where s.shop_id = $1 group by s.id order by s.code`,
    [h.shop.shopId],
  );
  return rows;
}
