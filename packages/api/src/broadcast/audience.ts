/**
 * The one audience function (EP-34-S2). A group or `All` becomes the active customers whose
 * consent is opted in (reachable) and those active customers who are not (skipped). An erased
 * customer is in neither. The count on screen, the preview and every send read the same rule from
 * here, and a send resolves it again at send time instead of reusing an earlier count. Consent is
 * the `customers.opted_in` copy that every consent write and opt-out reply keeps current
 * (customers/record-consent.ts); the send job still checks the ledger per recipient
 * (consentAtSend). The group query uses the customers_shop_group index. Nothing here logs a name
 * or a phone.
 */
import { AUDIENCES, type Audience, CUSTOMER_GROUPS } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';

type Queryable = pg.Pool | pg.PoolClient;
export interface AudienceCount {
  audience: Audience;
  reachable: number;
  skipped: number;
}
export interface ReachableCustomer {
  id: string;
  /** The customer code, e.g. CU-002. */
  code: string;
  name: string;
}
export interface ResolvedAudience {
  reachable: ReachableCustomer[];
  skipped: number;
}

/** The customers of an audience: active ones of one group, or of every group for `All`. */
const AUDIENCE_WHERE = `c.shop_id = $1 and c.status = 'active' and ($2::text = 'All' or c.customer_group = $2::text)`;

/** Reachable and skipped numbers for everyone and for each stored group, in one query. */
export async function countAudiences(client: Queryable, shop: ShopContext): Promise<AudienceCount[]> {
  const { rows } = await client.query<{ customer_group: string; reachable: number; skipped: number }>(
    `select c.customer_group,
            count(*) filter (where c.opted_in)::int as reachable,
            count(*) filter (where not c.opted_in)::int as skipped
       from customers c
      where c.shop_id = $1 and c.status = 'active'
      group by c.customer_group`,
    [shop.shopId],
  );
  const byGroup = new Map(rows.map((r) => [r.customer_group, r]));
  const group = (g: string): AudienceCount => ({
    audience: g as Audience,
    reachable: byGroup.get(g)?.reachable ?? 0,
    skipped: byGroup.get(g)?.skipped ?? 0,
  });
  const groups = CUSTOMER_GROUPS.map(group);
  const all: AudienceCount = {
    audience: 'All',
    reachable: groups.reduce((n, g) => n + g.reachable, 0),
    skipped: groups.reduce((n, g) => n + g.skipped, 0),
  };
  return AUDIENCES.map((a) => (a === 'All' ? all : (groups.find((g) => g.audience === a) as AudienceCount)));
}

/** The opted-in customers of an audience, by name then code, and how many active customers are not opted in. */
export async function resolveAudience(client: Queryable, shop: ShopContext, audience: Audience): Promise<ResolvedAudience> {
  const { rows } = await client.query<{ id: string; code: string; name: string; opted_in: boolean }>(
    `select c.id, c.code, c.name, c.opted_in
       from customers c
      where ${AUDIENCE_WHERE}
      order by c.name, c.code`,
    [shop.shopId, audience],
  );
  return {
    reachable: rows.filter((r) => r.opted_in).map((r) => ({ id: r.id, code: r.code, name: r.name })),
    skipped: rows.filter((r) => !r.opted_in).length,
  };
}

/** The first opted-in customer of an audience (the preview's sample), by the same order as resolveAudience. */
export async function firstReachable(client: Queryable, shop: ShopContext, audience: Audience): Promise<ReachableCustomer | undefined> {
  const { rows } = await client.query<ReachableCustomer>(
    `select c.id, c.code, c.name
       from customers c
      where ${AUDIENCE_WHERE} and c.opted_in
      order by c.name, c.code
      limit 1`,
    [shop.shopId, audience],
  );
  return rows[0];
}
