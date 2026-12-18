/**
 * List Leads (EP-28-S6, S7): the shop's one inbox, oldest first unless `order` is `newest`, keyset paged by
 * (arrived_at, id) in that direction. `tab` picks the states (statesOfTab); the three tab counts come from the same
 * statement as the page, so the numbers agree with the lists. Each row carries its SLA phase and
 * label and its age, computed from the server clock and the current SLA setting. A lead with no
 * arrival time (none is stored by any intake) is not listed.
 */
import { type contract, statesOfTab } from '@goldsmith/shared';
import { clampPageSize, decodeCursor, encodeCursor } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { LEAD_COLUMNS, type LeadRow, leadSlaSettings, toLeadRow } from './lead-store.js';
interface PageRow extends Omit<LeadRow, 'arrived_at' | 'taken_at'> {
  arrived_at: string;
  taken_at: string | null;
  /** PostgreSQL's own text of arrived_at, for the cursor. */
  arrived_text: string;
}
interface ListResult {
  glance: number;
  worked: number;
  all_count: number;
  rows: PageRow[];
}
export const listLeads: Handler<typeof contract.listLeads> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const after = input.cursor === undefined ? null : decodeCursor(input.cursor);
  // Fixed literals chosen here, never user text, so they are safe to put in the statement.
  const [dir, cmp] = input.order === 'newest' ? (['desc', '<'] as const) : (['asc', '>'] as const);
  const { rows } = await tx.client.query<ListResult>(
    `with counts as (
       select count(*) filter (where state = 'needs_glance')::int as glance,
              count(*) filter (where state in ('opened', 'being_worked'))::int as worked,
              count(*)::int as all_count
         from leads where shop_id = $1 and arrived_at is not null
     ), page as (
       select ${LEAD_COLUMNS}, l.arrived_at::text as arrived_text
         from leads l
         left join users u on u.shop_id = l.shop_id and u.id = l.taken_by
        where l.shop_id = $1 and l.arrived_at is not null and l.state = any($2::text[])
          and ($3::timestamptz is null or (l.arrived_at, l.id) ${cmp} ($3::timestamptz, $4::uuid))
          and ($6::text is null or l.broadcast_id = (select b.id from broadcasts b where b.shop_id = $1 and b.code = $6))
        order by l.arrived_at ${dir}, l.id ${dir}
        limit $5
     )
     select c.glance, c.worked, c.all_count,
            coalesce((select json_agg(p order by p.arrived_at ${dir}, p.id ${dir}) from page p), '[]'::json) as rows
       from counts c`,
    [ctx.shop.shopId, statesOfTab(input.tab), after?.[0] ?? null, after?.[1] ?? null, pageSize + 1, input.broadcastId ?? null],
  );
  const result = rows[0];
  const settings = await leadSlaSettings(tx.client, ctx.shop);
  const page = result.rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = result.rows.length > pageSize && last ? encodeCursor([last.arrived_text, last.id]) : null;
  const items = page.map((row) =>
    toLeadRow(
      { ...row, arrived_at: new Date(row.arrived_at), taken_at: row.taken_at === null ? null : new Date(row.taken_at) },
      ctx.at,
      settings,
    ),
  );
  return {
    ok: true,
    items,
    nextCursor,
    pageSize,
    counts: { glance: result.glance, worked: result.worked, all: result.all_count },
  };
};
