/**
 * Reads of a customer's touch add-ons and stone rates (touch estimates), shared by Read Customer
 * Terms and Set Customer Terms. Every active category and stone type is listed with the customer's
 * figure or null; a retired one is listed only when the customer holds a figure for it. Every query
 * is scoped by the shop.
 */
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
type Queryable = pg.Pool | pg.PoolClient;
export interface AddOnRow {
  id: string;
  code: string;
  name: string;
  retired: boolean;
  /** Basis points of a percent, or null when the customer has no figure. */
  addonBp: number | null;
}
export interface StoneRateRow {
  id: string;
  code: string;
  name: string;
  retired: boolean;
  /** Paise per gram, or null when the customer has no rate. */
  ratePaise: number | null;
}
/** `customerUuid` is the customer's id, not the code. */
export async function loadCustomerTerms(
  client: Queryable,
  shop: ShopContext,
  customerUuid: string,
): Promise<{ addOns: AddOnRow[]; stoneRates: StoneRateRow[] }> {
  const addOns = await client.query<{ id: string; code: string; name: string; status: string; addon_bp: number | null }>(
    `select c.id, c.code, c.name, c.status, a.addon_bp
       from categories c
       left join customer_category_addons a
         on a.shop_id = c.shop_id and a.category_id = c.id and a.customer_id = $2
      where c.shop_id = $1 and (c.status = 'active' or a.addon_bp is not null)
      order by c.sort_order, c.code`,
    [shop.shopId, customerUuid],
  );
  const stoneRates = await client.query<{ id: string; code: string; name: string; status: string; rate_paise: string | null }>(
    `select t.id, t.code, t.name, t.status, r.rate_paise
       from inclusion_types t
       left join customer_stone_rates r
         on r.shop_id = t.shop_id and r.inclusion_type_id = t.id and r.customer_id = $2
      where t.shop_id = $1 and (t.status = 'active' or r.rate_paise is not null)
      order by t.sort_order, t.code`,
    [shop.shopId, customerUuid],
  );
  return {
    addOns: addOns.rows.map((r) => ({ id: r.id, code: r.code, name: r.name, retired: r.status !== 'active', addonBp: r.addon_bp })),
    stoneRates: stoneRates.rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      retired: r.status !== 'active',
      ratePaise: r.rate_paise === null ? null : Number(r.rate_paise),
    })),
  };
}
