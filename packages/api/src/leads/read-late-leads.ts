/**
 * Read Late Leads (EP-28-S9 AC5): the data of the owner's "running late" card on `decisions`:
 * leads nobody has started working whose SLA has passed, oldest first, with one sentence for all
 * of them ("2 leads nobody has opened for over 8 hours"). The card itself is EP-32 (FU-EP28-03).
 */
import { type contract, HOUR, leadSla } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { LEAD_COLUMNS, type LeadRow, leadSlaSettings } from './lead-store.js';
export const readLateLeads: Handler<typeof contract.readLateLeads> = async (tx, ctx) => {
  const settings = await leadSlaSettings(tx.client, ctx.shop);
  const { rows } = await tx.client.query<LeadRow>(
    `select ${LEAD_COLUMNS} from leads l
       left join users u on u.shop_id = l.shop_id and u.id = l.taken_by
      where l.shop_id = $1 and l.state in ('needs_glance', 'opened') and l.arrived_at is not null
        and l.arrived_at <= $2::timestamptz - make_interval(hours => $3::int)
      order by l.arrived_at, l.id`,
    // Only leads at least the limit old in clock hours can be late; leadSla below decides (FU-EP28-02:
    // shop hours only make the due time later, so this stays a safe first cut).
    [ctx.shop.shopId, ctx.at, settings.leadSlaHours],
  );
  const now = ctx.at.getTime();
  const late = rows.filter(
    (row) => row.arrived_at !== null && leadSla({ arrivedAt: row.arrived_at.getTime(), state: row.state }, now, settings).phase === 'late',
  );
  const count = late.length;
  const sentence =
    count === 0 ? null : `${count} lead${count === 1 ? '' : 's'} nobody has opened for over ${settings.leadSlaHours} hours`;
  return {
    ok: true,
    count,
    sentence,
    items: late.map((row) => ({
      leadId: row.code,
      title: row.title ?? row.customer_name ?? row.code,
      hoursWaiting: Math.floor((now - (row.arrived_at as Date).getTime()) / HOUR),
    })),
  };
};
