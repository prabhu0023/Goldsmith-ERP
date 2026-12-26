/**
 * Helpers for the EP-26 stock-out tests: the production app (so the real stockOut handler and the
 * central permission check run) with Rajesh Verma (staff, `h.session`), Deepak Rao (staff), Sanjay
 * Seth (owner, `h.owner`) and a karigar user.
 */
import { type HarnessOptions, newSession, newUser } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
export interface StockOutHarness extends UsersHarness {
  deepak: { id: string; session: string };
  karigar: { id: string; session: string };
}
export async function startStockOutHarness(options: HarnessOptions = {}): Promise<StockOutHarness> {
  const h = await startUsersHarness(options);
  const deepakId = await newUser(h.pool, h.shop, { name: 'Deepak Rao', role: 'staff', teams: ['sales', 'finance'] });
  const karigarId = await newUser(h.pool, h.shop, { name: 'Lakshmi Devi', role: 'karigar' });
  return Object.assign(h, {
    deepak: { id: deepakId, session: await newSession(h.pool, h.shop, deepakId) },
    karigar: { id: karigarId, session: await newSession(h.pool, h.shop, karigarId) },
  });
}
export const SALE = { reference: 'REF-2026-1182', invoiceNo: 'INV-2026-0855' } as const;
/** A seller's sale count; 0 when they have no row yet. */
export async function salesCount(h: StockOutHarness, userId: string): Promise<number> {
  const { rows } = await h.pool.query<{ sales_count: number }>(
    'select sales_count from seller_sales_counts where shop_id = $1 and user_id = $2',
    [h.shop.shopId, userId],
  );
  return rows[0]?.sales_count ?? 0;
}
export async function setSalesCount(h: StockOutHarness, userId: string, count: number): Promise<void> {
  await h.pool.query(
    `insert into seller_sales_counts (shop_id, user_id, sales_count) values ($1, $2, $3)
     on conflict (shop_id, user_id) do update set sales_count = excluded.sales_count`,
    [h.shop.shopId, userId, count],
  );
}
export interface StockOutRow {
  code: string;
  seller_user_id: string;
  actor_user_id: string;
  billing_ref: string;
  invoice_no: string;
  at: Date;
  amount_inr: string | null;
  customer_id: string | null;
  tags: string[];
}
/** Every stock-out of the shop by code, with its pieces in sale order. */
export async function stockOutRows(h: StockOutHarness): Promise<StockOutRow[]> {
  const { rows } = await h.pool.query<StockOutRow>(
    `select s.code, s.seller_user_id, s.actor_user_id, s.billing_ref, s.invoice_no, s.at, s.amount_inr, s.customer_id,
            coalesce(array_agg(p.tag_no order by sp.position) filter (where p.id is not null), '{}') as tags
       from stock_outs s
       left join stock_out_pieces sp on sp.stock_out_id = s.id
       left join pieces p on p.id = sp.piece_id
      where s.shop_id = $1 group by s.id order by s.code`,
    [h.shop.shopId],
  );
  return rows;
}
export async function stockOutAudit(h: StockOutHarness) {
  const { rows } = await h.pool.query<{
    actor_id: string;
    actor_name: string;
    actor_role: string;
    at: Date;
    entity_type: string;
    entity_id: string;
    summary: string;
    detail: string | null;
    reference: string | null;
    before_value: Record<string, unknown>;
    after_value: Record<string, unknown>;
  }>(
    `select actor_id, actor_name, actor_role, at, entity_type, entity_id, summary, detail, reference, before_value, after_value
       from audit_entries where shop_id = $1 and kind = 'stock_out' order by at, id`,
    [h.shop.shopId],
  );
  return rows;
}
