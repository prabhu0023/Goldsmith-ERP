/**
 * Read Estimate: one estimate as the stored sheet (every figure as it was when it was made), its
 * approval when there is one, the stock-out once sold, and the totals as integer sums of the line
 * figures. An unknown code is not found. Staff and owner.
 */
import { type contract, estimateTotals, rupeesText, unitsToGrams } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { ESTIMATE_SELECT, type EstimateRow, type LineRow, toEstimateLine } from './estimate-store.js';

export const readEstimate: Handler<typeof contract.readEstimate> = async (tx, ctx, input) => {
  const shopId = ctx.shop.shopId;
  const { rows } = await tx.client.query<EstimateRow>(`${ESTIMATE_SELECT} where e.shop_id = $1 and e.code = $2`, [shopId, input.estimateId]);
  const row = rows[0];
  if (!row) throw new NotFoundError('Estimate', input.estimateId);
  const { rows: lines } = await tx.client.query<LineRow>(
    `select position, tag_no, name, category_name, huid, purity_label, gross_units::text as gross_units,
            stone_units::text as stone_units, net_units::text as net_units, touch_bp, add_on_bp, add_on_source, charged_bp,
            fine_units::text as fine_units, stones, stone_amount_paise::text as stone_amount_paise, hallmark_paise::text as hallmark_paise
       from estimate_lines
      where shop_id = $1 and estimate_id = $2
      order by position`,
    [shopId, row.id],
  );
  const approval = await tx.client.query<{ code: string; by_name: string; approved_at: Date }>(
    `select a.code, u.name as by_name, a.approved_at
       from estimate_approvals a join users u on u.shop_id = a.shop_id and u.id = a.approved_by
      where a.shop_id = $1 and a.estimate_id = $2`,
    [shopId, row.id],
  );
  const totals = estimateTotals(
    lines.map((l) => ({
      grossUnits: Number(l.gross_units),
      stoneUnits: Number(l.stone_units),
      netUnits: Number(l.net_units),
      fineUnits: Number(l.fine_units),
      stoneAmountPaise: Number(l.stone_amount_paise),
      hallmarkPaise: Number(l.hallmark_paise),
    })),
  );
  const approved = approval.rows[0];
  return {
    ok: true,
    estimate: {
      id: row.code,
      status: row.status,
      customer: { id: row.customer_code, name: row.customer_name, phone: row.customer_phone },
      note: row.note,
      createdByName: row.created_by_name,
      createdAt: row.created_at.toISOString(),
      approval: approved ? { code: approved.code, by: approved.by_name, at: approved.approved_at.toISOString() } : null,
      stockOut: row.stock_out_code === null || row.invoice_no === null ? null : { id: row.stock_out_code, invoiceNo: row.invoice_no },
      lines: lines.map(toEstimateLine),
      totals: {
        count: totals.count,
        grossG: unitsToGrams(totals.grossUnits),
        stoneG: unitsToGrams(totals.stoneUnits),
        netG: unitsToGrams(totals.netUnits),
        fineGold: unitsToGrams(totals.fineUnits),
        stoneAmount: rupeesText(totals.stoneAmountPaise),
        hallmarkPieces: totals.hallmarkPieces,
        hallmarkCharge: rupeesText(totals.hallmarkPaise),
      },
    },
  };
};
