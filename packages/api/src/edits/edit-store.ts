/**
 * Edit proposal rows (EP-25-S1): the locked reads the edit operations decide on, the one select
 * every read maps to the contract item, keyset pages over it, and the audit write every step uses
 * (entity type `edit`, entity id the ED code, reference the tag number, EP-25-S14).
 */
import {
  type AuditAction,
  EDIT_FIELD_WORDS,
  type EditableField,
  type EditProposalItem,
  type EditStatus,
  type EditValue,
  editDeltaUnits,
  netAfterUnits,
  type PieceState,
  unitsToGrams,
} from '@goldsmith/shared';
import type pg from 'pg';
import { type AuditActor, appendAudit } from '../audit/audit-writer.js';
import type { ShopContext } from '../db/shop-context.js';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { OperationCtx } from '../pipeline/registry.js';
type Queryable = pg.Pool | pg.PoolClient;
/** The open states: a proposal waiting for the owner. */
export const OPEN_EDIT_STATUSES: readonly EditStatus[] = ['proposed', 'token_sent'];
const isWeight = (field: EditableField): field is 'grossG' | 'stoneG' => field === 'grossG' || field === 'stoneG';
/** The value columns of a row, as read. Units come as text (bigint). */
interface ValueColumns {
  field: EditableField;
  before_units: string | null;
  after_units: string | null;
  before_count: number | null;
  after_count: number | null;
  before_text: string | null;
  after_text: string | null;
}
/** The stored value of one side of a row. */
export function storedValue(row: ValueColumns, side: 'before' | 'after'): EditValue {
  const units = side === 'before' ? row.before_units : row.after_units;
  const count = side === 'before' ? row.before_count : row.after_count;
  const text = side === 'before' ? row.before_text : row.after_text;
  if (isWeight(row.field)) return { units: Number(units) };
  if (row.field === 'stoneCount') return { count: Number(count) };
  return { text: text ?? '' };
}
/** The value columns to insert for a before and an after value. */
export function valueColumns(before: EditValue, after: EditValue): Record<string, number | string> {
  if ('units' in before && 'units' in after) return { before_units: before.units, after_units: after.units };
  if ('count' in before && 'count' in after) return { before_count: before.count, after_count: after.count };
  if ('text' in before && 'text' in after) return { before_text: before.text, after_text: after.text };
  throw new Error('An edit keeps both values in the same kind of column');
}
/** A value as the audit entry keeps it: integer units, a count or the text (EP-06-S5). */
export const auditValue = (v: EditValue): number | string => ('units' in v ? v.units : 'count' in v ? v.count : v.text);
/** A value as a summary sentence shows it: "48.6100 g", "5", "AB12CD". */
export const shownValue = (v: EditValue): string => ('units' in v ? `${unitsToGrams(v.units)} g` : 'count' in v ? String(v.count) : v.text);
/** "gross weight 48.6500 g → 48.6100 g" */
export const changeWords = (field: EditableField, before: EditValue, after: EditValue): string =>
  `${EDIT_FIELD_WORDS[field]} ${shownValue(before)} → ${shownValue(after)}`;
/** The piece an edit is proposed on, locked for update (S2: read under lock). */
export interface EditPiece {
  id: string;
  tagNo: string;
  name: string;
  status: PieceState;
  grossUnits: number;
  stoneUnits: number;
  stoneCount: number | null;
  huid: string | null;
  /** The purity list code the piece holds (PUR-002), else null. */
  purityCode: string | null;
  /** The purity label on the piece ("22K"). */
  purity: string | null;
  version: number;
}
export async function lockPieceForEdit(tx: Tx, shop: ShopContext, tagNo: string): Promise<EditPiece | null> {
  const { rows } = await tx.client.query<{
    id: string;
    tag_no: string;
    name: string;
    status: PieceState;
    gross_units: string;
    stone_units: string;
    stone_count: number | null;
    huid: string | null;
    purity_code: string | null;
    purity: string | null;
    version: number;
  }>(
    `select p.id, p.tag_no, p.name, p.status, p.gross_units::text as gross_units, p.stone_units::text as stone_units,
            p.stone_count, p.huid, pu.code as purity_code, p.purity, p.version
       from pieces p
       left join purities pu on pu.shop_id = p.shop_id and pu.id = p.purity_id
      where p.shop_id = $1 and p.tag_no = $2
        for update of p`,
    [shop.shopId, tagNo],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    tagNo: r.tag_no,
    name: r.name,
    status: r.status,
    grossUnits: Number(r.gross_units),
    stoneUnits: Number(r.stone_units),
    stoneCount: r.stone_count,
    huid: r.huid,
    purityCode: r.purity_code,
    purity: r.purity,
    version: r.version,
  };
}
/** An edit row locked for a decision, with its piece's tag. */
export interface LockedEdit extends ValueColumns {
  id: string;
  code: string;
  piece_id: string;
  status: EditStatus;
  version: number;
  proposed_by_id: string | null;
  proposed_by_name: string | null;
  reason: string | null;
  tag_no: string;
}
const LOCKED_COLUMNS = `e.id, e.code, e.piece_id, e.field, e.status, e.version, e.proposed_by_id, e.proposed_by_name, e.reason,
       e.before_units::text as before_units, e.after_units::text as after_units, e.before_count, e.after_count,
       e.before_text, e.after_text, p.tag_no`;
/** The edit with this code, locked for update; not_found when the shop has none. */
export async function lockEdit(tx: Tx, shop: ShopContext, code: string): Promise<LockedEdit> {
  const { rows } = await tx.client.query<LockedEdit>(
    `select ${LOCKED_COLUMNS}
       from piece_edits e join pieces p on p.shop_id = e.shop_id and p.id = e.piece_id
      where e.shop_id = $1 and e.code = $2
        for update of e`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Edit', code);
  return rows[0];
}
/** The open edits of a piece, locked for update, in code order. */
export async function lockOpenEditsOfPiece(tx: Tx, shop: ShopContext, pieceId: string): Promise<LockedEdit[]> {
  const { rows } = await tx.client.query<LockedEdit>(
    `select ${LOCKED_COLUMNS}
       from piece_edits e join pieces p on p.shop_id = e.shop_id and p.id = e.piece_id
      where e.shop_id = $1 and e.piece_id = $2 and e.status = any($3::text[])
      order by e.code
        for update of e`,
    [shop.shopId, pieceId, OPEN_EDIT_STATUSES],
  );
  return rows;
}
/** Mark every unused token of the edits used, with `reason` (S6, S10 AC2, S11 AC2). */
export async function burnOpenTokens(tx: Tx, shop: ShopContext, editIds: readonly string[], reason: string, at: Date): Promise<void> {
  await tx.client.query(
    `update edit_tokens set used_at = $4, used_reason = $3
      where shop_id = $1 and edit_id = any($2::uuid[]) and used_at is null`,
    [shop.shopId, editIds, reason, at],
  );
}
export interface EditAudit {
  kind: AuditAction;
  code: string;
  tagNo: string;
  summary: string;
  reason?: string | null;
  detail?: string | null;
  before: unknown;
  after: unknown;
  /** The edit_tokens id of the token sent or used (S14), never the token. */
  tokenReference?: string | null;
  /** Defaults to the session user. */
  actor?: AuditActor;
}
/** One entry for an edit step, in the operation's transaction (EP-25-S14). */
export async function writeEditAudit(tx: Tx, ctx: OperationCtx, entry: EditAudit): Promise<void> {
  await appendAudit(tx.client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: entry.actor ?? { kind: 'user', ...ctx.by },
    kind: entry.kind,
    entityType: 'edit',
    entityId: entry.code,
    ref: entry.tagNo,
    summary: entry.summary,
    reason: entry.reason ?? null,
    detail: entry.detail ?? null,
    tokenReference: entry.tokenReference ?? null,
    before: entry.before,
    after: entry.after,
  });
}
/** One row of the item select. */
interface ItemRow extends ValueColumns {
  id: string;
  code: string;
  version: number;
  status: EditStatus;
  reason: string | null;
  proposed_by_id: string | null;
  proposed_by_name: string;
  proposed_at: Date | null;
  decided_by_name: string | null;
  decided_at: Date | null;
  void_reason: 'sold' | 'scrapped' | null;
  refuse_reason: string | null;
  tag_no: string;
  piece_name: string;
  piece_status: PieceState;
  gross_units: string;
  stone_units: string;
  token_issued_at: Date | null;
  token_expires_at: Date | null;
  token_sent: boolean | null;
  page_sort: string | null;
}
/**
 * Every column an item needs: purity values by their label, proposer and decider names (from the
 * row, else the user), and the latest token of a `token_sent` row. Token digits are never stored,
 * so none can be read. `$1` is the shop.
 */
const ITEM_SELECT = (sortColumn: string) => `
  select e.id, e.code, e.version, e.status, e.field,
         e.before_units::text as before_units, e.after_units::text as after_units, e.before_count, e.after_count,
         coalesce(pb.label, e.before_text) as before_text, coalesce(pa.label, e.after_text) as after_text,
         e.reason, e.proposed_by_id, coalesce(e.proposed_by_name, u.name, '') as proposed_by_name, e.proposed_at,
         coalesce(e.decided_by_name, d.name) as decided_by_name, e.decided_at, e.void_reason, e.refuse_reason,
         p.tag_no, p.name as piece_name, p.status as piece_status,
         p.gross_units::text as gross_units, p.stone_units::text as stone_units,
         t.issued_at as token_issued_at, t.expires_at as token_expires_at,
         (t.used_reason is distinct from 'send_failed') as token_sent,
         e.${sortColumn}::text as page_sort
    from piece_edits e
    join pieces p on p.shop_id = e.shop_id and p.id = e.piece_id
    left join users u on u.shop_id = e.shop_id and u.id = e.proposed_by_id
    left join users d on d.shop_id = e.shop_id and d.id = e.decided_by_id
    left join purities pb on e.field = 'purity' and pb.shop_id = e.shop_id and pb.code = e.before_text
    left join purities pa on e.field = 'purity' and pa.shop_id = e.shop_id and pa.code = e.after_text
    left join lateral (
      select x.issued_at, x.expires_at, x.used_reason from edit_tokens x
       where x.shop_id = e.shop_id and x.edit_id = e.id
       order by x.issued_at desc limit 1
    ) t on e.status = 'token_sent'`;
/** Display string of one side: grams to four decimals, the count, or the text (purity by label). */
function shown(row: ItemRow, side: 'before' | 'after'): string {
  const v = storedValue(row, side);
  return 'units' in v ? unitsToGrams(v.units) : 'count' in v ? String(v.count) : v.text;
}
/** The contract item; mg change and net gold from integer units, the other weight as the piece has it now. */
export function toEditItem(row: ItemRow): EditProposalItem & { proposedById: string | null } {
  let deltaG: string | null = null;
  let netBeforeG: string | null = null;
  let netAfterG: string | null = null;
  if (isWeight(row.field)) {
    const before = Number(row.before_units);
    const after = Number(row.after_units);
    const piece = { grossUnits: Number(row.gross_units), stoneUnits: Number(row.stone_units) };
    deltaG = unitsToGrams(editDeltaUnits(before, after));
    netBeforeG = unitsToGrams(netAfterUnits(row.field, before, piece));
    netAfterG = unitsToGrams(netAfterUnits(row.field, after, piece));
  }
  return {
    editId: row.code,
    version: row.version,
    status: row.status,
    tagNo: row.tag_no,
    pieceName: row.piece_name,
    pieceStatus: row.piece_status,
    field: row.field,
    from: shown(row, 'before'),
    to: shown(row, 'after'),
    deltaG,
    netBeforeG,
    netAfterG,
    proposedBy: { name: row.proposed_by_name },
    reason: row.reason,
    proposedAt: row.proposed_at?.toISOString() ?? null,
    decidedBy: row.decided_by_name === null ? null : { name: row.decided_by_name },
    decidedAt: row.decided_at?.toISOString() ?? null,
    voidReason: row.void_reason,
    refuseReason: row.refuse_reason,
    token:
      row.token_issued_at === null || row.token_expires_at === null
        ? null
        : { issuedAt: row.token_issued_at.toISOString(), expiresAt: row.token_expires_at.toISOString(), sent: row.token_sent === true },
    proposedById: row.proposed_by_id,
  };
}
/** The edit with this code as an item, with its proposer's user id; null when the shop has none. */
export async function readEditItem(client: Queryable, shop: ShopContext, code: string) {
  const { rows } = await client.query<ItemRow>(`${ITEM_SELECT('proposed_at')} where e.shop_id = $1 and e.code = $2`, [shop.shopId, code]);
  return rows[0] ? toEditItem(rows[0]) : null;
}
export interface EditPageQuery {
  /** Conditions on `e` after the shop; parameters from `$2`. */
  where: string;
  params: readonly unknown[];
  sortColumn: 'proposed_at' | 'decided_at';
  direction: 'asc' | 'desc';
  cursor?: string;
  pageSize: number;
}
/**
 * One keyset page of items on (sortColumn, id), in either direction, with the shared cursor
 * (pipeline/paging.ts). Rows whose sort time is empty are not listed.
 */
export async function pageOfEdits(client: Queryable, shop: ShopContext, q: EditPageQuery) {
  const params: unknown[] = [shop.shopId, ...q.params];
  let after = '';
  if (q.cursor !== undefined) {
    const [sortText, id] = decodeCursor(q.cursor);
    params.push(sortText, id);
    const op = q.direction === 'asc' ? '>' : '<';
    after = ` and (e.${q.sortColumn}, e.id) ${op} ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
  }
  params.push(q.pageSize + 1);
  const rows = await client
    .query<ItemRow>(
      `${ITEM_SELECT(q.sortColumn)}
        where e.shop_id = $1 and ${q.where} and e.${q.sortColumn} is not null${after}
        order by e.${q.sortColumn} ${q.direction}, e.id ${q.direction}
        limit $${params.length}`,
      params,
    )
    .then(
      (res) => res.rows,
      (err: unknown) => {
        // A well-formed cursor whose time PostgreSQL cannot read: data exception.
        if (q.cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
          throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
        }
        throw err;
      },
    );
  const page = rows.slice(0, q.pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > q.pageSize && last?.page_sort ? encodeCursor([last.page_sort, last.id]) : null;
  return { items: page.map((row) => withoutProposerId(toEditItem(row))), nextCursor };
}
/** The contract item, less the proposer's user id the handlers check against. */
export function withoutProposerId({ proposedById: _id, ...item }: ReturnType<typeof toEditItem>): EditProposalItem {
  return item;
}
