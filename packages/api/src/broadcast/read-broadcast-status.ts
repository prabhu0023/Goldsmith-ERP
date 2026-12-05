/**
 * Read Broadcast status (EP-34-S11): the counts of a broadcast, computed on the server in one
 * aggregate over its recipient rows. Sent is every row handed to WhatsApp (sent, delivered or
 * read); delivered counts a delivered or read row; opened is the read receipt; replied is a row
 * with a reply time; failed groups by its redacted reason. The reply list names each customer who
 * answered with the lead the reply became. Counts only move forward because the rows do
 * (broadcast-receipts.ts). Names are returned to the shop floor only and are never logged.
 */
import type { contract } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { readBroadcastRow } from './broadcast-store.js';

interface Totals {
  sent: number;
  delivered: number;
  opened: number;
  replied: number;
  failed: number;
  recipient_count: number | null;
  skipped_count: number | null;
}

export const readBroadcastStatus: Handler<typeof contract.readBroadcastStatus> = async (tx, ctx, input) => {
  const broadcast = await readBroadcastRow(tx.client, ctx.shop, input.broadcastId);
  const shopId = ctx.shop.shopId;
  const totals = await tx.client.query<Totals>(
    `select count(*) filter (where r.send_status in ('sent', 'delivered', 'read'))::int as sent,
            count(*) filter (where r.send_status in ('delivered', 'read') or r.delivered_at is not null)::int as delivered,
            count(*) filter (where r.send_status = 'read' or r.opened_at is not null)::int as opened,
            count(*) filter (where r.replied_at is not null)::int as replied,
            count(*) filter (where r.send_status = 'failed')::int as failed,
            b.recipient_count, b.skipped_count
       from broadcasts b
       left join broadcast_recipients r on r.shop_id = b.shop_id and r.broadcast_id = b.id
      where b.shop_id = $1 and b.id = $2
      group by b.recipient_count, b.skipped_count`,
    [shopId, broadcast.id],
  );
  const failures = await tx.client.query<{ reason: string; count: number }>(
    `select coalesce(skip_reason, 'No reason was given.') as reason, count(*)::int as count
       from broadcast_recipients
      where shop_id = $1 and broadcast_id = $2 and send_status = 'failed'
      group by 1 order by count desc, reason`,
    [shopId, broadcast.id],
  );
  const replies = await tx.client.query<{ customer_code: string; customer_name: string; lead_code: string | null; replied_at: Date }>(
    `select c.code as customer_code, c.name as customer_name, l.code as lead_code, r.replied_at
       from broadcast_recipients r
       join customers c on c.shop_id = r.shop_id and c.id = r.customer_id
       left join leads l on l.shop_id = r.shop_id and l.id = r.lead_id
      where r.shop_id = $1 and r.broadcast_id = $2 and r.replied_at is not null
      order by r.replied_at, c.code`,
    [shopId, broadcast.id],
  );
  const t = totals.rows[0];
  return {
    ok: true,
    status: broadcast.status,
    recipientCount: t?.recipient_count ?? 0,
    skippedCount: t?.skipped_count ?? 0,
    sent: t?.sent ?? 0,
    delivered: t?.delivered ?? 0,
    opened: t?.opened ?? 0,
    replied: t?.replied ?? 0,
    failed: t?.failed ?? 0,
    failedReasons: failures.rows,
    replies: replies.rows.map((r) => ({
      customerId: r.customer_code,
      customerName: r.customer_name,
      leadId: r.lead_code,
      repliedAt: r.replied_at.toISOString(),
    })),
  };
};
