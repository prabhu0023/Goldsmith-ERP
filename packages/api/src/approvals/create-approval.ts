/**
 * Create Approval: send in-stock pieces to an existing customer on a memo, in one transaction.
 * Order: refuse an empty list, a blank customer and a due date that is not a real YYYY-MM-DD day;
 * lock the customer (active, never created here); lock the lead when one is given and check it can
 * still be routed (as stockOut does); resolve the tags (each once, case-insensitive, in the order
 * entered) and lock the pieces in tag order; refuse the first piece that is not in stock (a piece
 * already on a memo names that memo); then store the memo (APR-<year>-NNN) and its lines with the
 * tag weights, move the pieces to on_approval through updatePieceState and write approval_created.
 * Any refusal writes nothing. The audit entry holds codes and tags only, no customer name or phone.
 */
import { APPROVAL_MESSAGES, approvalCodePrefix, assertCanRoute, type contract, DomainError, shopDate } from '@goldsmith/shared';
import { appendAudit } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { loadCustomerForUpdate } from '../customers/customer-store.js';
import { loadLead } from '../leads/lead-store.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { updatePieceState } from '../stock/update-piece-state.js';
import { assertDueDate, emitApprovalMoved } from './approval-store.js';
interface LockedPiece {
  id: string;
  tag_no: string;
  status: string;
  gross_units: string;
  stone_units: string;
}
export const createApproval: Handler<typeof contract.createApproval> = async (tx, ctx, input) => {
  if (input.tagNos.length === 0) throw new DomainError(APPROVAL_MESSAGES.noPieces);
  const customerCode = input.customerId.trim();
  if (customerCode === '') throw new DomainError(APPROVAL_MESSAGES.pickCustomer);
  const dueDate = assertDueDate(input.dueDate);
  const shopId = ctx.shop.shopId;
  const customer = await loadCustomerForUpdate(tx, ctx.shop, customerCode);
  const lead = input.leadId === undefined ? null : await loadLead(tx.client, ctx.shop, input.leadId, true);
  if (lead) assertCanRoute(lead.state);
  // Each tag once, in the order it was entered; matched ignoring case.
  const entered: string[] = [];
  const seen = new Set<string>();
  for (const tag of input.tagNos) {
    const key = tag.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entered.push(tag);
  }
  const { rows: locked } = await tx.client.query<LockedPiece>(
    `select id, tag_no, status, gross_units::text as gross_units, stone_units::text as stone_units from pieces
      where shop_id = $1 and upper(tag_no) = any($2::text[])
      order by tag_no for update`,
    [shopId, entered.map((t) => t.toUpperCase())],
  );
  const byUpper = new Map(locked.map((p) => [p.tag_no.toUpperCase(), p]));
  const pieces = entered.map((tag) => {
    const piece = byUpper.get(tag.toUpperCase());
    if (!piece) throw new NotFoundError('Piece', tag);
    return piece;
  });
  for (const piece of pieces) {
    if (piece.status === 'in_stock') continue;
    if (piece.status === 'on_approval') {
      const { rows } = await tx.client.query<{ code: string }>(
        `select a.code from approval_pieces ap join approvals a on a.shop_id = ap.shop_id and a.id = ap.approval_id
          where ap.shop_id = $1 and ap.piece_id = $2 and ap.status in ('out', 'held')`,
        [shopId, piece.id],
      );
      if (rows[0]) throw new DomainError(APPROVAL_MESSAGES.alreadyOnApproval(piece.tag_no, rows[0].code));
    }
    throw new DomainError(APPROVAL_MESSAGES.notInStock(piece.tag_no));
  }
  const tagNos = pieces.map((p) => p.tag_no);
  const code = await nextCode(tx.client, ctx.shop, { table: 'approvals', prefix: approvalCodePrefix(shopDate(ctx.at.getTime())), pad: 3 });
  const memo = await insertScoped<{ id: string }>(tx.client, ctx.shop, 'approvals', {
    code,
    customer_id: customer.id,
    lead_id: lead?.id ?? null,
    due_date: dueDate,
    note: input.note === undefined || input.note === '' ? null : input.note,
    created_by: ctx.by.id,
    created_at: ctx.at,
  });
  for (const [position, piece] of pieces.entries()) {
    await insertScoped(tx.client, ctx.shop, 'approval_pieces', {
      approval_id: memo.id,
      piece_id: piece.id,
      position,
      gross_units: piece.gross_units,
      stone_units: piece.stone_units,
    });
  }
  await updatePieceState(tx, ctx, { tagNos, to: 'on_approval', operation: 'approval_created' });
  await appendAudit(tx.client, {
    shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'approval_created',
    entityId: code,
    ref: lead?.code ?? null,
    summary: `${code}: ${tagNos.length === 1 ? '1 piece' : `${tagNos.length} pieces`} out for ${customer.code} due ${dueDate}`,
    detail: JSON.stringify({ tags: tagNos }),
    after: { customerId: customer.code, leadId: lead?.code ?? null, dueDate, tags: tagNos },
  });
  for (const tag of tagNos) await emitApprovalMoved(tx, ctx, tag);
  return { ok: true, id: code };
};
