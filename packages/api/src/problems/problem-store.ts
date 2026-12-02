/**
 * Problem rows (EP-24-S1): one open or cleared problem on exactly one parcel, job or piece. The
 * raiser is stored by user id, name and role, at the server clock.
 */
import { type OperationResult, problemCardTitle, type ProblemTargetKind } from '@goldsmith/shared';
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
/** The problem with this code, locked `for update` until the transaction ends; null when the shop has none. */
export async function lockProblem(tx: Tx, ctx: OperationCtx, code: string): Promise<ProblemRow | null> {
  const { rows } = await tx.client.query<ProblemRow>(`select ${PROBLEM_COLUMNS} from problems where shop_id = $1 and code = $2 for update`, [
    ctx.shop.shopId,
    code,
  ]);
  return rows[0] ?? null;
}
/** Mark the (locked, open) problem cleared by the session user now. */
export async function markCleared(tx: Tx, ctx: OperationCtx, problemUuid: string): Promise<void> {
  await tx.client.query(
    `update problems set status = 'cleared', cleared_by = $3, cleared_by_name = $4, cleared_at = $5
      where shop_id = $1 and id = $2`,
    [ctx.shop.shopId, problemUuid, ctx.by.id, ctx.by.name, ctx.at],
  );
}
/** The line the clear's audit entry carries (S9, S13 AC2): "Raised by Vijay Kumar: Two kemp stones cracked". */
export const raisedByLine = (p: Pick<ProblemRow, 'raised_by_name' | 'text'>): string => `Raised by ${p.raised_by_name ?? 'someone'}: ${p.text}`;
export type ProblemView = OperationResult<'readProblemsOn'>['problems'][number];
/** A problem as the reads answer it; `targetId` is the parcel code, job code or tag number. */
export function toProblemView(
  p: Pick<ProblemRow, 'code' | 'target_kind' | 'raised_by_name' | 'raised_by_role' | 'raised_at'> & { text: string | null },
  targetId: string,
): ProblemView {
  return {
    id: p.code,
    targetKind: p.target_kind,
    targetId,
    text: p.text ?? '',
    raisedByName: p.raised_by_name,
    raisedByRole: p.raised_by_role,
    raisedAt: p.raised_at.toISOString(),
    // Older seeded rows may lack the raiser; every raise stores both.
    title: problemCardTitle({ raisedByName: p.raised_by_name ?? 'Someone', raisedByRole: p.raised_by_role ?? 'staff', targetKind: p.target_kind, targetId }),
  };
}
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
