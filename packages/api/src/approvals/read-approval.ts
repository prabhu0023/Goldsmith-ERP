/**
 * Read Approval: one memo with its lines, the shop's name, address and GSTIN for the printout (no
 * phone is stored for the shop) and the totals strip. An unknown code is not found. No amounts.
 */
import { type contract, shopDate, unitsToGrams } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { memoFacts, readMemoRow } from './approval-store.js';
interface LineRow {
  position: number;
  tag_no: string;
  name: string;
  purity: string | null;
  huid: string | null;
  gross_units: string;
  stone_units: string;
  status: 'out' | 'held' | 'returned' | 'sold';
  held_gap_units: string | null;
  held_at: Date | null;
  returned_at: Date | null;
  scale_name: string | null;
  decision: 'accepted' | 'rejected' | null;
  decision_note: string | null;
  sold_on: string | null;
}
export const readApproval: Handler<typeof contract.readApproval> = async (tx, ctx, input) => {
  const memo = await readMemoRow(tx.client, ctx.shop, input.approvalId);
  if (!memo) throw new NotFoundError('Approval', input.approvalId);
  const { rows: lines } = await tx.client.query<LineRow>(
    `select ap.position, p.tag_no, p.name, p.purity, p.huid, ap.gross_units::text as gross_units, ap.stone_units::text as stone_units,
            ap.status, ap.held_gap_units::text as held_gap_units, ap.held_at, ap.returned_at, s.name as scale_name,
            ap.decision, ap.decision_note, so.code as sold_on
       from approval_pieces ap
       join pieces p on p.shop_id = ap.shop_id and p.id = ap.piece_id
       join approvals a on a.shop_id = ap.shop_id and a.id = ap.approval_id
       left join scales s on s.shop_id = ap.shop_id and s.id = ap.held_scale_id
       left join stock_outs so on so.shop_id = ap.shop_id and so.id = ap.stock_out_id
      where a.shop_id = $1 and a.code = $2
      order by ap.position`,
    [ctx.shop.shopId, input.approvalId],
  );
  const { rows: shops } = await tx.client.query<{ name: string; address: string | null; gstin: string | null }>(
    'select name, address, gstin from shops where id = $1',
    [ctx.shop.shopId],
  );
  const { state, totals } = memoFacts(memo, shopDate(ctx.at.getTime()));
  return {
    ok: true,
    approval: {
      id: memo.code,
      shop: shops[0],
      customer: { id: memo.customer_code, name: memo.customer_name, phone: memo.customer_phone },
      leadId: memo.lead_code,
      dueDate: memo.due_date,
      note: memo.note,
      createdByName: memo.created_by_name,
      createdAt: memo.created_at.toISOString(),
      status: memo.status,
      state: state.state,
      label: state.label,
      daysLeft: state.daysLeft,
      lines: lines.map((l) => ({
        position: l.position + 1,
        tagNo: l.tag_no,
        name: l.name,
        purity: l.purity,
        huid: l.huid,
        grossG: unitsToGrams(Number(l.gross_units)),
        stoneG: unitsToGrams(Number(l.stone_units)),
        netG: unitsToGrams(Number(l.gross_units) - Number(l.stone_units)),
        status: l.status,
        heldGapG: l.held_gap_units === null ? null : unitsToGrams(Number(l.held_gap_units)),
        heldAt: l.held_at?.toISOString() ?? null,
        returnedAt: l.returned_at?.toISOString() ?? null,
        scaleName: l.scale_name,
        decision: l.decision,
        decisionNote: l.decision_note,
        soldOn: l.sold_on,
      })),
      totals: {
        count: lines.length,
        grossG: unitsToGrams(totals.grossUnits),
        stoneG: unitsToGrams(totals.stoneUnits),
        netG: unitsToGrams(totals.netUnits),
      },
    },
  };
};
