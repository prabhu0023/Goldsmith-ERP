/**
 * List Parcels (EP-21-S10): open and stopped parcels (a released one is not listed), newest
 * arrival first on (arrived_at desc, id desc), keyset paged with the shared cursor
 * (pipeline/paging.ts). Tagged and expected are counted from pieces and manifest rows, never from
 * weight; `oldestDraftAt` is the earliest tag time of the parcel's draft pieces. One statement
 * with aggregates, no query per row. Every parcel gets `arrived_at` when it is made (hand-over,
 * no-job arrival, seed), so the keyset never meets a null.
 */
import type { contract, OperationResult, ParcelStage, ParcelStatus } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
interface ListRow {
  id: string;
  code: string;
  karigar_code: string;
  karigar_name: string;
  job_code: string | null;
  po_ref: string | null;
  arrived_at: Date;
  stage: ParcelStage;
  status: ParcelStatus;
  version: number;
  tagged: number;
  expected: number;
  oldest_draft_at: Date | null;
  page_sort: string;
}
type Item = OperationResult<'listParcels'>['items'][number];
const toItem = (row: ListRow): Item => ({
  id: row.code,
  karigar: { id: row.karigar_code, name: row.karigar_name },
  jobId: row.job_code,
  poRef: row.po_ref,
  arrivedAt: row.arrived_at.toISOString(),
  stage: row.stage,
  status: row.status,
  tagged: row.tagged,
  expected: row.expected,
  oldestDraftAt: row.oldest_draft_at?.toISOString() ?? null,
  version: row.version,
});
export const listParcels: Handler<typeof contract.listParcels> = async (tx, ctx, input) => {
  const { cursor } = input;
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  let after = '';
  if (cursor !== undefined) {
    const [sortText, id] = decodeCursor(cursor);
    params.push(sortText, id);
    after = ' and (p.arrived_at, p.id) < ($2::timestamptz, $3::uuid)';
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<ListRow>(
      `select p.id, p.code, k.code as karigar_code, k.name as karigar_name, j.code as job_code, p.po_ref,
              p.arrived_at, p.stage, p.status, p.version, p.arrived_at::text as page_sort,
              coalesce(pc.tagged, 0)::int as tagged, pc.oldest_draft_at, coalesce(m.expected, 0)::int as expected
         from parcels p
         join karigars k on k.shop_id = p.shop_id and k.id = p.karigar_id
         left join karigar_jobs j on j.shop_id = p.shop_id and j.id = p.job_id
         left join lateral (
           select count(*) as tagged, min(x.tagged_at) filter (where x.status = 'draft') as oldest_draft_at
             from pieces x where x.shop_id = p.shop_id and x.parcel_id = p.id
         ) pc on true
         left join lateral (
           select sum(r.item_count) as expected
             from parcel_manifest_rows r where r.shop_id = p.shop_id and r.parcel_id = p.id
         ) m on true
        where p.shop_id = $1 and p.status in ('open', 'stopped') and p.arrived_at is not null${after}
        order by p.arrived_at desc, p.id desc
        limit $${params.length}`,
      params,
    )
    .then(
      (res) => res.rows,
      (err: unknown) => {
        // A well-formed cursor whose time PostgreSQL cannot read: data exception.
        if (cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
          throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
        }
        throw err;
      },
    );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null;
  return { ok: true, items: page.map(toItem), nextCursor, pageSize };
};
