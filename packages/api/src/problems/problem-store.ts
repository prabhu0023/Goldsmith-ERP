/**
 * Problem rows (EP-24-S1): one open or cleared problem on exactly one parcel, job or piece. The
 * raiser is stored by user id, name and role, at the server clock.
 */
import type { ProblemTargetKind } from '@goldsmith/shared';
import { insertScoped } from '../db/shop-context.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
export interface ProblemRow {
  id: string;
  code: string;
  target_kind: ProblemTargetKind;
  parcel_id: string | null;
  job_id: string | null;
  piece_id: string | null;
  text: string;
  raised_by: string | null;
  raised_by_name: string | null;
  raised_by_role: 'owner' | 'staff' | 'karigar' | null;
  raised_at: Date;
  status: 'open' | 'cleared';
  cleared_by: string | null;
  cleared_by_name: string | null;
  cleared_at: Date | null;
}
const TARGET_COLUMN = { parcel: 'parcel_id', job: 'job_id', piece: 'piece_id' } as const satisfies Record<ProblemTargetKind, string>;
const PROBLEM_COLUMNS = `id, code, target_kind, parcel_id, job_id, piece_id, text, raised_by, raised_by_name, raised_by_role,
  raised_at, status, cleared_by, cleared_by_name, cleared_at`;
/** Store an open problem on the target (uuid), raised by the session user now. */
export async function insertProblem(
  tx: Tx,
  ctx: OperationCtx,
  { code, kind, targetUuid, text }: { code: string; kind: ProblemTargetKind; targetUuid: string; text: string },
): Promise<void> {
  await insertScoped(tx.client, ctx.shop, 'problems', {
    code,
    target_kind: kind,
    [TARGET_COLUMN[kind]]: targetUuid,
    text,
    raised_by: ctx.by.id,
    raised_by_name: ctx.by.name,
    raised_by_role: ctx.by.role,
    raised_at: ctx.at,
    status: 'open',
  });
}
/** How many problems are open on the target (uuid). */
export async function countOpenProblems(tx: Tx, ctx: OperationCtx, kind: ProblemTargetKind, targetUuid: string): Promise<number> {
  const { rows } = await tx.client.query<{ n: number }>(
    `select count(*)::int as n from problems
      where shop_id = $1 and target_kind = $2 and ${TARGET_COLUMN[kind]} = $3 and status = 'open'`,
    [ctx.shop.shopId, kind, targetUuid],
  );
  return rows[0].n;
}
/** The open problems on the target (uuid), oldest first. */
export async function openProblemsOn(tx: Tx, ctx: OperationCtx, kind: ProblemTargetKind, targetUuid: string): Promise<ProblemRow[]> {
  const { rows } = await tx.client.query<ProblemRow>(
    `select ${PROBLEM_COLUMNS} from problems
      where shop_id = $1 and target_kind = $2 and ${TARGET_COLUMN[kind]} = $3 and status = 'open'
      order by raised_at, id`,
    [ctx.shop.shopId, kind, targetUuid],
  );
  return rows;
}
