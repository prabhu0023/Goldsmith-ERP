/**
 * On-approval memo rows (the approvals module): the memo and line locks every operation starts
 * with, the check that closes a memo when its last open line settles, the live event for a piece
 * that moved, and the selects the two reads share. Lock order for every operation: the memo, then
 * its line, then the piece (updatePieceState locks the piece). Weights are integer units.
 */
import { APPROVAL_MESSAGES, type ApprovalLineStatus, approvalState, DomainError, memoTotals, unitsToGrams } from '@goldsmith/shared';
import type pg from 'pg';
import { appendAudit } from '../audit/audit-writer.js';
import type { ShopContext } from '../db/shop-context.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import { INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';
type Queryable = pg.Pool | pg.PoolClient;
export interface LockedApproval {
  id: string;
  code: string;
  customer_id: string;
  customer_code: string;
  lead_id: string | null;
  lead_code: string | null;
  /** Shop date YYYY-MM-DD. */
  due_date: string;
  status: 'open' | 'closed';
}
/** The memo with this code, locked for update; not found when the shop has none. */
export async function loadApprovalForUpdate(tx: Tx, shop: ShopContext, code: string): Promise<LockedApproval> {
  const { rows } = await tx.client.query<LockedApproval>(
    `select a.id, a.code, a.customer_id, c.code as customer_code, a.lead_id, l.code as lead_code,
            a.due_date::text as due_date, a.status
       from approvals a
       join customers c on c.shop_id = a.shop_id and c.id = a.customer_id
       left join leads l on l.shop_id = a.shop_id and l.id = a.lead_id
      where a.shop_id = $1 and a.code = $2
        for update of a`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Approval', code);
  return rows[0];
}
export interface LockedLine {
  id: string;
  piece_id: string;
  tag_no: string;
  status: ApprovalLineStatus;
  gross_units: string;
  held_gross_units: string | null;
}
/** The line of this memo for a tag (matched ignoring case), locked for update; null when the tag is not on the memo. */
export async function lockLine(tx: Tx, shop: ShopContext, approvalId: string, tagNo: string): Promise<LockedLine | null> {
  const { rows } = await tx.client.query<LockedLine>(
    `select ap.id, ap.piece_id, p.tag_no, ap.status, ap.gross_units::text as gross_units, ap.held_gross_units::text as held_gross_units
       from approval_pieces ap join pieces p on p.shop_id = ap.shop_id and p.id = ap.piece_id
      where ap.shop_id = $1 and ap.approval_id = $2 and upper(p.tag_no) = upper($3)
        for update of ap`,
    [shop.shopId, approvalId, tagNo],
  );
  return rows[0] ?? null;
}
/** The sentence for a line that is not `out` (held, returned, sold); null when it can be settled. */
export function lineRefusal(tag: string, status: ApprovalLineStatus): string | null {
  if (status === 'out') return null;
  return status === 'held' ? APPROVAL_MESSAGES.heldWaiting(tag) : APPROVAL_MESSAGES.settled(tag);
}
/**
 * Close the memo when no line is out or held: status closed, closed_at, one approval_closed entry.
 * Returns whether it closed. The memo is already locked by the caller.
 */
export async function closeIfSettled(tx: Tx, ctx: OperationCtx, approval: LockedApproval): Promise<boolean> {
  const { rows } = await tx.client.query<{ open: number; total: number }>(
    `select count(*) filter (where status in ('out', 'held'))::int as open, count(*)::int as total
       from approval_pieces where shop_id = $1 and approval_id = $2`,
    [ctx.shop.shopId, approval.id],
  );
  if (rows[0].open > 0) return false;
  await tx.client.query(`update approvals set status = 'closed', closed_at = $3 where shop_id = $1 and id = $2`, [
    ctx.shop.shopId,
    approval.id,
    ctx.at,
  ]);
  await appendAudit(tx.client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'approval_closed',
    entityId: approval.code,
    ref: approval.lead_code,
    summary: `${approval.code} closed: all ${rows[0].total === 1 ? '1 piece is' : `${rows[0].total} pieces are`} returned or sold`,
    before: { status: 'open' },
    after: { status: 'closed' },
  });
  return true;
}
/** Tell the screens a piece moved on or off approval or was held: reads the piece's version after the move. */
export async function emitApprovalMoved(tx: Tx, ctx: OperationCtx, tagNo: string): Promise<void> {
  const { rows } = await tx.client.query<{ version: number }>('select version from pieces where shop_id = $1 and tag_no = $2', [
    ctx.shop.shopId,
    tagNo,
  ]);
  if (!rows[0]) throw new NotFoundError('Piece', tagNo);
  await emitLiveEvent(tx, ctx.shop, 'approval.moved', { entityId: tagNo, entityVersion: rows[0].version, at: ctx.at });
}
/** A due date as typed: YYYY-MM-DD and a real calendar day, else null. */
export function readDueDate(text: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? m[0] : null;
}
export function assertDueDate(text: string): string {
  const date = readDueDate(text);
  if (date === null) throw new DomainError(APPROVAL_MESSAGES.dueDate);
  return date;
}
interface LineJson {
  s: ApprovalLineStatus;
  g: number;
  st: number;
}
export interface MemoRow {
  id: string;
  code: string;
  status: 'open' | 'closed';
  note: string | null;
  lead_code: string | null;
  created_at: Date;
  due_date: string;
  customer_code: string;
  customer_name: string;
  customer_phone: string | null;
  created_by_name: string;
  held: number;
  lines: LineJson[];
}
/** `$1` is the shop; one memo per row with its lines as json (status and the two weights). */
export const MEMO_SELECT = `
  select a.id, a.code, a.status, a.note, l.code as lead_code, a.created_at, a.due_date::text as due_date,
         c.code as customer_code, c.name as customer_name, c.phone as customer_phone, u.name as created_by_name,
         (select count(*)::int from approval_pieces ap where ap.shop_id = a.shop_id and ap.approval_id = a.id and ap.status = 'held') as held,
         (select coalesce(json_agg(json_build_object('s', ap.status, 'g', ap.gross_units, 'st', ap.stone_units) order by ap.position), '[]'::json)
            from approval_pieces ap where ap.shop_id = a.shop_id and ap.approval_id = a.id) as lines
    from approvals a
    join customers c on c.shop_id = a.shop_id and c.id = a.customer_id
    join users u on u.shop_id = a.shop_id and u.id = a.created_by
    left join leads l on l.shop_id = a.shop_id and l.id = a.lead_id`;
/** The memo's state words and weights, from its lines and today's shop date. */
export function memoFacts(row: MemoRow, today: string) {
  const state = approvalState({ dueDate: row.due_date, today, lines: row.lines.map((l) => l.s) });
  const totals = memoTotals(row.lines.map((l) => ({ grossUnits: l.g, stoneUnits: l.st })));
  return { state, totals };
}
export function toApprovalItem(row: MemoRow, today: string) {
  const { state, totals } = memoFacts(row, today);
  return {
    id: row.code,
    customer: { id: row.customer_code, name: row.customer_name, phone: row.customer_phone },
    leadId: row.lead_code,
    createdAt: row.created_at.toISOString(),
    dueDate: row.due_date,
    status: row.status,
    state: state.state,
    label: state.label,
    daysLeft: state.daysLeft,
    pieceCount: row.lines.length,
    settledCount: row.lines.filter((l) => l.s === 'returned' || l.s === 'sold').length,
    heldCount: row.held,
    netG: unitsToGrams(totals.netUnits),
    createdByName: row.created_by_name,
  };
}
export function encodeApprovalCursor(row: Pick<MemoRow, 'due_date' | 'code'>): string {
  return Buffer.from(JSON.stringify([row.due_date, row.code]), 'utf8').toString('base64url');
}
/** The cursor of listApprovals: the due date and code of the last row; anything else is refused. */
export function decodeApprovalCursor(text: string): [string, string] {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
  }
  if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== 'string' || typeof value[1] !== 'string' || readDueDate(value[0]) === null) {
    throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
  }
  return [value[0], value[1]];
}
/** One memo as a row; null when the shop has none with this code. */
export async function readMemoRow(client: Queryable, shop: ShopContext, code: string): Promise<MemoRow | null> {
  const { rows } = await client.query<MemoRow>(`${MEMO_SELECT} where a.shop_id = $1 and a.code = $2`, [shop.shopId, code]);
  return rows[0] ?? null;
}
