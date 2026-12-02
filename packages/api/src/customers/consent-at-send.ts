/**
 * The consent check at send time (EP-39-S6, local part). Every outbound customer message (EP-12-S5
 * send path, EP-33 wishes, EP-34 broadcasts; wiring is FU-102) calls this just before handing the
 * message to the provider. It reads the latest committed ledger entry (by time, then entry order),
 * so an opt-out that committed after the send was drafted or queued stops it. A customer with no
 * entry, whose latest entry is an opt-out, or who is erased or unknown, is not allowed; the
 * reason is the one the recipient row records ("opted out").
 */
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';

export interface ConsentAtSend {
  allowed: boolean;
  reason: 'opted_out' | null;
}

export async function consentAtSend(
  client: pg.Pool | pg.PoolClient,
  shop: ShopContext,
  customerCode: string,
): Promise<ConsentAtSend> {
  const { rows } = await client.query<{ kind: 'opt_in' | 'opt_out' | null }>(
    `select latest.kind
       from customers c
       left join lateral (
         select e.kind from consent_events e
          where e.shop_id = c.shop_id and e.customer_id = c.id
          order by e.at desc, e.seq desc
          limit 1
       ) latest on true
      where c.shop_id = $1 and c.code = $2 and c.status = 'active'`,
    [shop.shopId, customerCode],
  );
  return rows[0]?.kind === 'opt_in' ? { allowed: true, reason: null } : { allowed: false, reason: 'opted_out' };
}
