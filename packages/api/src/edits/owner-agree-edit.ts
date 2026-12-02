/**
 * Create Edit token (EP-25-S5, S6, S9): the owner agrees to an open proposal and a 6-digit token
 * goes to his own WhatsApp. Under the edit's row lock: a decided proposal is refused, then the
 * version the caller read is checked, then the token limits run (S9) before anything is created
 * or sent. An earlier unused token is marked used (`reissued`) in the same transaction, so only
 * the new one works. The new token row keeps only the hash, issued now and expiring 10 minutes
 * later; the digits are held as a secret on the transaction (no audit entry may contain them)
 * and handed to the sender. The proposal becomes `token_sent`.
 *
 * A failed or refused send still commits: the new token is marked used (`send_failed`), so no
 * undelivered token can apply, the entry is written, and the answer says the code could not be
 * sent. Audited `edit_token_sent` with the token record id as token reference and the WhatsApp
 * message code in the detail; announced to the owner and the proposer.
 */
import { type contract, DomainError, EDIT_MESSAGES } from '@goldsmith/shared';
import { holdSecrets } from '../audit/audit-writer.js';
import { StaleWriteError } from '../db/versioned.js';
import { emitLiveEvent } from '../live/emit-live-event.js';
import type { Handler } from '../pipeline/registry.js';
import { type EditHandlerDeps, limitsOf, senderOf, tokenSecretOf } from './edit-deps.js';
import { burnOpenTokens, changeWords, lockEdit, OPEN_EDIT_STATUSES, storedValue, writeEditAudit } from './edit-store.js';
import { assertTokenRequestAllowed } from './edit-token-rate-limit.js';
import { issueToken } from './edit-tokens.js';

export function createOwnerAgreeEdit(deps: EditHandlerDeps): Handler<typeof contract.ownerAgreeEdit> {
  return async (tx, ctx, input) => {
    const edit = await lockEdit(tx, ctx.shop, input.editId);
    if (!OPEN_EDIT_STATUSES.includes(edit.status)) throw new DomainError(EDIT_MESSAGES.alreadyDecided);
    if (input.version !== undefined && input.version !== edit.version) throw new StaleWriteError('PieceEdit', edit.code, input.version);
    await assertTokenRequestAllowed(tx, ctx, edit.id, limitsOf(deps));
    await burnOpenTokens(tx, ctx.shop, [edit.id], 'reissued', ctx.at);
    const token = await issueToken(tx, ctx.shop, edit.id, tokenSecretOf(deps), ctx.at);
    holdSecrets(tx.client, [token.digits]);
    const { rows } = await tx.client.query<{ version: number }>(
      `update piece_edits set status = 'token_sent' where shop_id = $1 and id = $2 returning version`,
      [ctx.shop.shopId, edit.id],
    );
    const result = await senderOf(deps).send(ctx.shop, {
      ownerUserId: ctx.by.id,
      tagNo: edit.tag_no,
      editCode: edit.code,
      digits: token.digits,
      tokenId: token.id,
    });
    const sent = result.status === 'sent';
    await tx.client.query(
      `update edit_tokens
          set sent_message_id = $3,
              used_at = case when $4 then null else $5::timestamptz end,
              used_reason = case when $4 then null else 'send_failed' end
        where shop_id = $1 and id = $2`,
      [ctx.shop.shopId, token.id, result.messageId, sent, ctx.at],
    );
    const change = changeWords(edit.field, storedValue(edit, 'before'), storedValue(edit, 'after'));
    const message = result.messageId === null ? 'no WhatsApp message' : `WhatsApp message ${result.messageId}`;
    await writeEditAudit(tx, ctx, {
      kind: 'edit_token_sent',
      code: edit.code,
      tagNo: edit.tag_no,
      summary: sent
        ? `Token sent for edit ${edit.code} on ${edit.tag_no}: ${change}`
        : `Token for edit ${edit.code} on ${edit.tag_no} could not be sent: ${change}`,
      detail: sent ? `Sent as ${message}` : `Not sent (${message})`,
      tokenReference: token.id,
      before: { status: edit.status },
      after: { status: 'token_sent', sent, expiresAt: token.expiresAt.toISOString() },
    });
    await emitLiveEvent(tx, ctx.shop, 'edit.proposed', {
      entityId: edit.code,
      entityVersion: rows[0].version,
      at: ctx.at,
      proposerUserId: edit.proposed_by_id,
      payload: { actorUserId: ctx.by.id, status: 'token_sent' },
    });
    return { ok: true, sent, message: sent ? null : EDIT_MESSAGES.sendFailed, expiresAt: token.expiresAt.toISOString() };
  };
}
