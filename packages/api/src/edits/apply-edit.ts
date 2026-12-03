/**
 * Update Apply edit (EP-25-S7, S8, G18): the owner applies an open proposal and the piece takes
 * the new value. The transaction locks the piece, then the proposal (the order Update Piece state
 * and the void use), then, through the token check, the token row. In order:
 *   - the piece is not stopped (EP-24-S2) and its weights may be written (EP-22-S8: a billed or
 *     scrapped piece is refused with its sentence, before any token work);
 *   - the proposal is still open and at the version the caller read;
 *   - the piece is in stock;
 *   - with the shop rule `requireEditToken` on (read here, on the server), the proposal has a
 *     token and the entered one is right (EP-25-S8); with it off no token is needed;
 *   - the value is checked again against the piece as it is now (S3).
 * The one piece column is written (bumping the piece version), the proposal is `applied` with the
 * owner as decider, and its tokens are marked used. Audited `edit_applied` with the field and net
 * gold before and after in units, the proposer and reason, and the token reference; "Edit
 * applied" goes to the proposer and every stock screen after commit (EP-25-S12).
 */
import {
  type contract,
  DomainError,
  EDIT_MESSAGES,
  type EditableField,
  type EditValue,
  netUnits,
  unitsToGrams,
} from '@goldsmith/shared';
import { holdSecrets } from '../audit/audit-writer.js';
import { StaleWriteError, updateVersioned } from '../db/versioned.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import { assertPieceNotStopped } from '../parcels/tag-write.js';
import { ApiError, NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { withHuidUniqueViolations } from '../reference/tag-checks.js';
import { readShopSettings } from '../settings/settings-store.js';
import { assertPieceWritable, type FrozenPieceField } from '../stock/piece-guards.js';
import { type EditHandlerDeps, limitsOf, poolOf, tokenSecretOf } from './edit-deps.js';
import { assertInStockForEdit, validateEditValue } from './edit-guards.js';
import {
  auditValue,
  burnOpenTokens,
  changeWords,
  type EditPiece,
  lockEdit,
  lockPieceForEdit,
  OPEN_EDIT_STATUSES,
  storedValue,
  writeEditAudit,
} from './edit-store.js';
import { checkEnteredToken } from './edit-tokens.js';

/** The frozen piece fields an edit of `field` writes. */
const frozenFieldsOf = (field: EditableField): FrozenPieceField[] => (field === 'grossG' || field === 'stoneG' ? [field] : []);

/** The stored new value as the proposer typed it, for the check again at apply. */
const rawOf = (v: EditValue): string => ('units' in v ? unitsToGrams(v.units) : 'count' in v ? String(v.count) : v.text);

/** The piece column(s) an edit of `field` sets to `value`. */
function pieceColumns(field: EditableField, value: EditValue, purity: { id: string | null; label: string | null }): Record<string, unknown> {
  switch (field) {
    case 'grossG':
      return { gross_units: 'units' in value ? value.units : null };
    case 'stoneG':
      return { stone_units: 'units' in value ? value.units : null };
    case 'stoneCount':
      return { stone_count: 'count' in value ? value.count : null };
    case 'purity':
      return { purity_id: purity.id, purity: purity.label };
    case 'huid':
      return { huid: 'text' in value ? value.text : null };
    case 'name':
      return { name: 'text' in value ? value.text : null };
  }
}

/** Net gold of the piece with `value` in `field` (units). */
function netWith(piece: EditPiece, field: EditableField, value: EditValue): number {
  const gross = field === 'grossG' && 'units' in value ? value.units : piece.grossUnits;
  const stones = field === 'stoneG' && 'units' in value ? value.units : piece.stoneUnits;
  return netUnits(gross, stones);
}

export function createApplyEdit(deps: EditHandlerDeps): Handler<typeof contract.applyEdit> {
  return async (tx, ctx, input) => {
    const shopId = ctx.shop.shopId;
    const found = await tx.client.query<{ tag_no: string }>(
      `select p.tag_no from piece_edits e join pieces p on p.shop_id = e.shop_id and p.id = e.piece_id
        where e.shop_id = $1 and e.code = $2`,
      [shopId, input.editId],
    );
    if (!found.rows[0]) throw new NotFoundError('Edit', input.editId);
    const piece = await lockPieceForEdit(tx, ctx.shop, found.rows[0].tag_no);
    if (!piece) throw new NotFoundError('Edit', input.editId);
    const edit = await lockEdit(tx, ctx.shop, input.editId);
    assertPieceNotStopped(piece);
    assertPieceWritable(piece, frozenFieldsOf(edit.field));
    if (!OPEN_EDIT_STATUSES.includes(edit.status)) throw new DomainError(EDIT_MESSAGES.alreadyDecided);
    if (input.version !== undefined && input.version !== edit.version) throw new StaleWriteError('PieceEdit', edit.code, input.version);
    assertInStockForEdit(piece);
    const { requireEditToken } = (await readShopSettings(tx.client, ctx.shop)).settings;
    let tokenId: string | null = null;
    if (requireEditToken) {
      if (edit.status !== 'token_sent') throw new DomainError(EDIT_MESSAGES.askForToken);
      if (input.token === undefined) throw new ValidationError('token', EDIT_MESSAGES.tokenWrong);
      holdSecrets(tx.client, [input.token]);
      tokenId = await checkEnteredToken(poolOf(deps), tx, ctx.shop, {
        editId: edit.id,
        digits: input.token,
        secret: tokenSecretOf(deps),
        maxAttempts: limitsOf(deps).maxAttempts,
        at: ctx.at,
      });
    }
    const { before, after, purityId } = await validateEditValue(tx, ctx.shop, piece, edit.field, rawOf(storedValue(edit, 'after')));
    const label =
      edit.field === 'purity' && purityId !== null
        ? ((await tx.client.query<{ label: string }>('select label from purities where shop_id = $1 and id = $2', [shopId, purityId])).rows[0]
            ?.label ?? null)
        : null;
    const write = () =>
      updateVersioned<{ version: number }>(tx.client, ctx.shop, {
        table: 'pieces',
        id: piece.id,
        expectedVersion: piece.version,
        set: pieceColumns(edit.field, after, { id: purityId, label }),
      });
    let written: { version: number };
    if (edit.field === 'huid' && 'text' in after) {
      try {
        written = await withHuidUniqueViolations(tx, ctx.shop, after.text, write);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'validation') throw new ValidationError('to', err.message);
        throw err;
      }
    } else {
      written = await write();
    }
    const decided = await tx.client.query<{ version: number }>(
      `update piece_edits set status = 'applied', decided_by_id = $3, decided_by_name = $4, decided_at = $5
        where shop_id = $1 and id = $2 returning version`,
      [shopId, edit.id, ctx.by.id, ctx.by.name, ctx.at],
    );
    await burnOpenTokens(tx, ctx.shop, [edit.id], 'applied', ctx.at);
    const proposer = edit.proposed_by_name ?? 'unknown';
    await writeEditAudit(tx, ctx, {
      kind: 'edit_applied',
      code: edit.code,
      tagNo: piece.tagNo,
      summary: `Edit ${edit.code} on ${piece.tagNo} applied: ${changeWords(edit.field, before, after)} · ${
        tokenId === null ? 'No token (rule off)' : 'Token used'
      }`,
      reason: edit.reason,
      detail: edit.reason ? `Proposed by ${proposer}: ${edit.reason}` : `Proposed by ${proposer}`,
      tokenReference: tokenId,
      before: { [edit.field]: auditValue(before), netG: netWith(piece, edit.field, before) },
      after: { [edit.field]: auditValue(after), netG: netWith(piece, edit.field, after), proposer },
    });
    await emitLiveEvent(tx, ctx.shop, 'edit.applied', {
      entityId: piece.tagNo,
      entityVersion: written.version,
      at: ctx.at,
      proposerUserId: edit.proposed_by_id,
      payload: { actorUserId: ctx.by.id, editId: edit.code, editVersion: decided.rows[0].version, field: edit.field },
    });
    return { ok: true };
  };
}
