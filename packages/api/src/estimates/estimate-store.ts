/**
 * Estimate rows (touch estimates): the lock every write starts with and the selects the two reads
 * share. Lock order for a sale: the estimate, then the customer, then the pieces. Weights are
 * integer units, touch is basis points and money is paise; they leave as texts (unitsToGrams,
 * touchText, rupeesText). Every query is scoped by the shop.
 */
import { type EstimateStatus, type OperationResult, rupeesText, touchText, unitsToGrams } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';

export interface LockedEstimate {
  id: string;
  code: string;
  customer_id: string;
  customer_code: string;
  status: EstimateStatus;
  created_by: string;
}

/** The estimate with this code, locked for update; not found when the shop has none. */
export async function loadEstimateForUpdate(tx: Tx, shop: ShopContext, code: string): Promise<LockedEstimate> {
  const { rows } = await tx.client.query<LockedEstimate>(
    `select e.id, e.code, e.customer_id, c.code as customer_code, e.status, e.created_by
       from estimates e
       join customers c on c.shop_id = e.shop_id and c.id = e.customer_id
      where e.shop_id = $1 and e.code = $2
        for update of e`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Estimate', code);
  return rows[0];
}

export interface EstimateRow {
  id: string;
  code: string;
  status: EstimateStatus;
  note: string | null;
  created_at: Date;
  customer_code: string;
  customer_name: string;
  customer_phone: string | null;
  created_by_name: string;
  stock_out_code: string | null;
  invoice_no: string | null;
  line_count: number;
  fine_units: string;
  /** The created-at time as PostgreSQL writes it: the sort half of the page cursor. */
  page_sort: string;
}

/** `$1` is the shop; one estimate per row with its line count and the sum of its fine gold units. */
export const ESTIMATE_SELECT = `
  select e.id, e.code, e.status, e.note, e.created_at, e.created_at::text as page_sort,
         c.code as customer_code, c.name as customer_name, c.phone as customer_phone, u.name as created_by_name,
         so.code as stock_out_code, so.invoice_no,
         (select count(*)::int from estimate_lines l where l.shop_id = e.shop_id and l.estimate_id = e.id) as line_count,
         (select coalesce(sum(l.fine_units), 0)::text from estimate_lines l where l.shop_id = e.shop_id and l.estimate_id = e.id) as fine_units
    from estimates e
    join customers c on c.shop_id = e.shop_id and c.id = e.customer_id
    join users u on u.shop_id = e.shop_id and u.id = e.created_by
    left join stock_outs so on so.shop_id = e.shop_id and so.id = e.stock_out_id`;

export function toEstimateItem(row: EstimateRow): OperationResult<'listEstimates'>['items'][number] {
  return {
    id: row.code,
    status: row.status,
    customer: { id: row.customer_code, name: row.customer_name, phone: row.customer_phone },
    createdAt: row.created_at.toISOString(),
    createdByName: row.created_by_name,
    pieceCount: row.line_count,
    fineGold: unitsToGrams(Number(row.fine_units)),
    stockOutId: row.stock_out_code,
  };
}

export interface StoredStone {
  type: string;
  weightUnits: number;
  ratePaise: number;
  amountPaise: number;
}

export interface LineRow {
  position: number;
  tag_no: string;
  name: string;
  category_name: string | null;
  huid: string | null;
  purity_label: string;
  gross_units: string;
  stone_units: string;
  net_units: string;
  touch_bp: number;
  add_on_bp: number;
  add_on_source: 'customer' | 'none';
  charged_bp: number;
  fine_units: string;
  stones: StoredStone[];
  stone_amount_paise: string;
  hallmark_paise: string;
}

export function toEstimateLine(l: LineRow) {
  return {
    position: l.position + 1,
    tagNo: l.tag_no,
    name: l.name,
    categoryName: l.category_name,
    huid: l.huid,
    purity: l.purity_label,
    grossG: unitsToGrams(Number(l.gross_units)),
    stoneG: unitsToGrams(Number(l.stone_units)),
    netG: unitsToGrams(Number(l.net_units)),
    touch: touchText(l.touch_bp),
    addOn: touchText(l.add_on_bp),
    addOnSource: l.add_on_source,
    chargedTouch: touchText(l.charged_bp),
    fineGold: unitsToGrams(Number(l.fine_units)),
    stones: l.stones.map((s) => ({
      type: s.type,
      weightG: unitsToGrams(s.weightUnits),
      rate: rupeesText(s.ratePaise),
      amount: rupeesText(s.amountPaise),
    })),
    stoneAmount: rupeesText(Number(l.stone_amount_paise)),
    hallmarkCharge: rupeesText(Number(l.hallmark_paise)),
  };
}
