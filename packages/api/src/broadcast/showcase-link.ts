/**
 * Create and Revoke the public showcase link (EP-34-S14a). The link is
 * `${APP_URL}/showcase#t=<token>`; the token is derived (showcase-link-token.ts), 256 bits, and only
 * its SHA-256 is stored. The expiry is `now + SHOWCASE_LINK_DAYS` days, set by the server.
 *   - Create: an older version is refused (409); a showcase with no piece in stock is refused with
 *     "None of these pieces are in stock now.". A showcase whose link is still open answers the same
 *     link and expiry again (the token is rebuilt, nothing changes, nothing is audited), so a second
 *     "Copy a link" never ends a link already shared. An expired or revoked link gets a new one
 *     (link_seq + 1). The token is held before the audit write, so no entry can carry it; the entry
 *     names the showcase code and link_seq only. The address is in this answer only.
 *   - Revoke: sets revoked_at, so the link stops at once. A showcase with no link, or whose link
 *     was already revoked, is refused with a plain sentence.
 * Staff and owner may do both.
 */
import { BROADCAST_MESSAGES, type contract, DomainError } from '@goldsmith/shared';
import { appendAudit, holdSecrets } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import { ApiError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { deriveShowcaseToken, issueShowcaseLink, showcaseLinkUrl } from './showcase-link-token.js';
import { readShowcaseRow, SHOWCASE_CONFLICT, showcasePieces } from './showcase-store.js';
import type { ShowcaseLinkConfig } from './start-broadcast.js';
export const createShowcaseLink =
  (link: ShowcaseLinkConfig): Handler<typeof contract.createShowcaseLink> =>
  async (tx, ctx, input) => {
    const { client } = tx;
    const now = ctx.at;
    const showcase = await readShowcaseRow(client, ctx.shop, input.showcaseId, true);
    if (showcase.version !== input.version) throw new ApiError('conflict', SHOWCASE_CONFLICT);
    const pieces = await showcasePieces(client, ctx.shop, showcase.id);
    if (!pieces.some((p) => p.status === 'in_stock')) throw new DomainError(BROADCAST_MESSAGES.noneInStock);
    if (!link.key) throw new Error('Showcase links need SESSION_SECRET');
    const open = showcase.link_seq > 0 && showcase.revoked_at === null && showcase.link_expires_at !== null && showcase.link_expires_at.getTime() > now.getTime();
    if (open && showcase.link_expires_at) {
      const token = deriveShowcaseToken(link.key, showcase.id, showcase.link_seq);
      auditNoChange(client);
      return { ok: true, id: showcase.code, url: showcaseLinkUrl(link.appUrl, token), expiresAt: showcase.link_expires_at.toISOString() };
    }
    const issued = await issueShowcaseLink(client, ctx.shop, { showcaseId: showcase.id, key: link.key, appUrl: link.appUrl, now });
    holdSecrets(client, [issued.token, issued.url]);
    const linkSeq = showcase.link_seq + 1;
    await appendAudit(client, {
      shopId: ctx.shop.shopId,
      at: now,
      actor: { kind: 'user', ...ctx.by },
      kind: 'showcase_link_created',
      entityType: 'showcase',
      entityId: showcase.code,
      tokenReference: `${showcase.code}#${linkSeq}`,
      summary: `Public link ${linkSeq} made for showcase ${showcase.code}`,
      after: { sequence: linkSeq, expiresAt: issued.expiresAt.toISOString(), pieceIds: pieces.map((p) => p.tag_no) },
    });
    return { ok: true, id: showcase.code, url: issued.url, expiresAt: issued.expiresAt.toISOString() };
  };
export const revokeShowcaseLink: Handler<typeof contract.revokeShowcaseLink> = async (tx, ctx, input) => {
  const { client } = tx;
  const showcase = await readShowcaseRow(client, ctx.shop, input.showcaseId, true);
  if (showcase.link_seq === 0) throw new DomainError(BROADCAST_MESSAGES.noLinkToRevoke);
  if (showcase.revoked_at !== null) throw new DomainError(BROADCAST_MESSAGES.linkAlreadyRevoked);
  await client.query('update showcases set revoked_at = $3 where shop_id = $1 and id = $2', [ctx.shop.shopId, showcase.id, ctx.at]);
  await appendAudit(client, {
    shopId: ctx.shop.shopId,
    at: ctx.at,
    actor: { kind: 'user', ...ctx.by },
    kind: 'showcase_link_revoked',
    entityType: 'showcase',
    entityId: showcase.code,
    tokenReference: `${showcase.code}#${showcase.link_seq}`,
    summary: `Public link ${showcase.link_seq} of showcase ${showcase.code} revoked`,
    before: { revokedAt: null },
    after: { sequence: showcase.link_seq, revokedAt: ctx.at.toISOString() },
  });
  return { ok: true };
};
