/**
 * Wish reads (EP-33): the customers with a birthday or anniversary on two shop days, found
 * through the month-and-day indexes customers_dob_month_day and customers_anniversary_month_day
 * (S2 AC5); this year's wishes of those customers; the latest (approved) template version of an
 * occasion; the wish sender slots.
 */
import { monthDayOf, type WishOccasion, type WishStatus } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
type Queryable = pg.Pool | pg.PoolClient;
export interface OccasionCustomer {
  id: string;
  code: string;
  name: string;
  customer_group: string;
  phone: string | null;
  /** YYYY-MM-DD. */
  dob: string | null;
  anniversary: string | null;
  consent_kind: 'opt_in' | 'opt_out' | null;
  last_piece_name: string | null;
  piece_count: number;
}
/**
 * Active customers whose dob or anniversary has the month and day of `today` or `tomorrow`. The
 * comparisons are written exactly as the index expressions, so the planner can use them.
 */
export const OCCASIONS_SQL = `
  select c.id, c.code, c.name, c.customer_group, c.phone, c.dob::text as dob, c.anniversary::text as anniversary,
         latest.kind as consent_kind, last_piece.name as last_piece_name, coalesce(pieces.n, 0)::int as piece_count
    from customers c
    left join lateral (
      select e.kind from consent_events e
       where e.shop_id = c.shop_id and e.customer_id = c.id
       order by e.at desc, e.seq desc
       limit 1
    ) latest on true
    left join lateral (
      select h.name from customer_history h
       where h.shop_id = c.shop_id and h.customer_id = c.id
       order by h.on_at desc nulls last, h.position desc
       limit 1
    ) last_piece on true
    left join lateral (
      select count(*) as n from customer_history h where h.shop_id = c.shop_id and h.customer_id = c.id
    ) pieces on true
   where c.shop_id = $1 and c.status = 'active'
     and c.id in (
       select d.id from customers d
        where d.shop_id = $1 and d.dob is not null
          and ((extract(month from d.dob)::int = $2 and extract(day from d.dob)::int = $3)
            or (extract(month from d.dob)::int = $4 and extract(day from d.dob)::int = $5))
       union
       select a.id from customers a
        where a.shop_id = $1 and a.anniversary is not null
          and ((extract(month from a.anniversary)::int = $2 and extract(day from a.anniversary)::int = $3)
            or (extract(month from a.anniversary)::int = $4 and extract(day from a.anniversary)::int = $5))
     )
   order by c.name, c.code`;
export function occasionsParams(shop: ShopContext, days: { today: string; tomorrow: string }): unknown[] {
  const t = monthDayOf(days.today);
  const n = monthDayOf(days.tomorrow);
  return [shop.shopId, t.month, t.day, n.month, n.day];
}
export async function customerOccasionsOn(
  client: Queryable,
  shop: ShopContext,
  days: { today: string; tomorrow: string },
): Promise<OccasionCustomer[]> {
  const { rows } = await client.query<OccasionCustomer>(OCCASIONS_SQL, occasionsParams(shop, days));
  return rows;
}
export interface WishOfYear {
  code: string;
  customer_id: string;
  kind: WishOccasion;
  occasion_year: number;
  delivery_status: WishStatus;
  sent_at: Date | null;
  failure_reason: string | null;
  sender_name: string | null;
}
/** The wishes of `customerIds` for the occasion years `years`. */
export async function wishesOfYear(
  client: Queryable,
  shop: ShopContext,
  customerIds: readonly string[],
  years: readonly number[],
): Promise<WishOfYear[]> {
  if (customerIds.length === 0) return [];
  const { rows } = await client.query<WishOfYear>(
    `select w.code, w.customer_id, w.kind, w.occasion_year, w.delivery_status, w.sent_at, w.failure_reason,
            coalesce(s.wish_display_name, s.display_name, w.sender_name) as sender_name
       from wishes w
       left join whatsapp_sender_identities s on s.shop_id = w.shop_id and s.id = w.sender_identity_id
      where w.shop_id = $1 and w.customer_id = any($2::uuid[]) and w.occasion_year = any($3::int[])`,
    [shop.shopId, customerIds, years],
  );
  return rows;
}
export interface WishTemplateRow {
  id: string;
  occasion: WishOccasion;
  text: string;
  version: number;
  provider_template_name: string;
}
const TEMPLATE_COLUMNS = 'wt.id, wt.occasion, wt.text, wt.version, wt.provider_template_name';
/** The newest version of the occasion whose WhatsApp template is approved, or undefined. */
export async function latestApprovedTemplate(
  client: Queryable,
  shop: ShopContext,
  occasion: WishOccasion,
): Promise<WishTemplateRow | undefined> {
  const { rows } = await client.query<WishTemplateRow>(
    `select ${TEMPLATE_COLUMNS}
       from wish_templates wt
       join whatsapp_templates t on t.shop_id = wt.shop_id and t.name = wt.provider_template_name and t.status = 'approved'
      where wt.shop_id = $1 and wt.occasion = $2
      order by wt.version desc
      limit 1`,
    [shop.shopId, occasion],
  );
  return rows[0];
}
/** The newest version of the occasion, approved or not. */
export async function latestTemplate(
  client: Queryable,
  shop: ShopContext,
  occasion: WishOccasion,
): Promise<WishTemplateRow | undefined> {
  const { rows } = await client.query<WishTemplateRow>(
    `select ${TEMPLATE_COLUMNS} from wish_templates wt
      where wt.shop_id = $1 and wt.occasion = $2 order by wt.version desc limit 1`,
    [shop.shopId, occasion],
  );
  return rows[0];
}
export interface WishSlot {
  id: string;
  display_name: string;
  wish_display_name: string | null;
  wish_sender_slot: 1 | 2;
  active: boolean;
  wish_default: boolean;
}
/** The sender identities that hold a wish slot, slot 1 first. */
export async function wishSlots(client: Queryable, shop: ShopContext): Promise<WishSlot[]> {
  const { rows } = await client.query<WishSlot>(
    `select id, display_name, wish_display_name, wish_sender_slot, active, wish_default
       from whatsapp_sender_identities
      where shop_id = $1 and wish_sender_slot is not null
      order by wish_sender_slot`,
    [shop.shopId],
  );
  return rows;
}
