/**
 * List Open problems (EP-24-S8): the open problems the caller may see, oldest first on
 * (raised_at, id), keyset paged with the shared cursor (pipeline/paging.ts) in ascending order.
 * One statement; the target's code comes from a join. Scope by role, in SQL: the owner sees every
 * problem, staff those on parcels and pieces, a karigar those on his own jobs (an unlinked karigar
 * gets an empty page). Every raise stores raised_at, so the keyset never meets a null.
 */
import type { contract, ProblemTargetKind } from '@goldsmith/shared';
import { callerKarigarId } from '../auth/karigar-scope.js';
import { ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { type ProblemRow, toProblemView } from './problem-store.js';
interface ListRow extends Pick<ProblemRow, 'id' | 'code' | 'raised_by_name' | 'raised_by_role' | 'raised_at'> {
  target_kind: ProblemTargetKind;
  target_id: string;
  text: string | null;
  page_sort: string;
}
export const listOpenProblems: Handler<typeof contract.listOpenProblems> = async (tx, ctx, input) => {
  const { cursor } = input;
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  let scope = '';
  if (ctx.by.role === 'staff') scope = ` and p.target_kind in ('parcel', 'piece')`;
  if (ctx.by.role === 'karigar') {
    const own = await callerKarigarId(tx, ctx);
    if (own === null) return { ok: true, items: [], nextCursor: null, pageSize };
    params.push(own);
    scope = ` and p.target_kind = 'job' and j.karigar_id = $${params.length}`;
  }
  let after = '';
  if (cursor !== undefined) {
    const [sortText, id] = decodeCursor(cursor);
    params.push(sortText, id);
    after = ` and (p.raised_at, p.id) > ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
  }
  params.push(pageSize + 1);
  const rows = await tx.client
    .query<ListRow>(
      `select p.id, p.code, p.target_kind, coalesce(pa.code, j.code, pi.tag_no) as target_id, p.text, p.raised_by_name,
              p.raised_by_role, p.raised_at, p.raised_at::text as page_sort
         from problems p
         left join parcels pa on pa.shop_id = p.shop_id and pa.id = p.parcel_id
         left join karigar_jobs j on j.shop_id = p.shop_id and j.id = p.job_id
         left join pieces pi on pi.shop_id = p.shop_id and pi.id = p.piece_id
        where p.shop_id = $1 and p.status = 'open' and p.raised_at is not null${scope}${after}
        order by p.raised_at, p.id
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
  return { ok: true, items: page.map((r) => toProblemView(r, r.target_id)), nextCursor, pageSize };
};
