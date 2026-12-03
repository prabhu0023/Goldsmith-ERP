/**
 * The edit token sweep (EP-10-S8, EP-25-S6). Every minute, unused tokens past their expires_at
 * (issued_at + TOKEN_TTL_MS, 10 minutes) are marked expired at the moment they ran out. The check
 * at use refuses an old token even before the sweep runs. The audit entry names the token's record
 * id (edit_tokens.id), never the token value. The SQL only touches unexpired rows, so it needs no key.
 */
import { writeJobAudit } from '../job-audit.js';
import type { JobDefinition } from '../job-definition.js';
const LABEL = 'token sweep';
export const editTokenExpiryJob: JobDefinition = {
  name: 'edit-token-expiry',
  label: LABEL,
  schedule: { kind: 'every', minutes: 1 },
  maxAttempts: 3,
  async handler(tx, ctx) {
    const { rows } = await tx.client.query<{ id: string; code: string; expired_at: Date }>(
      `update edit_tokens t set expired_at = t.expires_at
         from piece_edits e
        where t.shop_id = $1 and e.shop_id = t.shop_id and e.id = t.edit_id
          and t.used_at is null and t.expired_at is null and t.expires_at <= $2
        returning t.id, e.code, t.expired_at`,
      [ctx.shop.shopId, ctx.now],
    );
    rows.sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
    for (const token of rows) {
      await writeJobAudit(tx.client, ctx.shop, LABEL, {
        kind: 'edit_token_expired',
        at: ctx.now,
        summary: `Edit token for ${token.code} expired`,
        detail: `token ref ${token.id}`,
        reference: token.code,
        tokenReference: token.id,
        before: { expiredAt: null },
        after: { expiredAt: token.expired_at.toISOString() },
      });
    }
  },
};
