/**
 * Create, Update and Read Showcase draft (EP-34-S12). A showcase is built from in-stock pieces
 * only: any other tag, sold or unknown, is refused with "<tag> is not in stock, so it cannot be
 * shown." and the draft stays as it was (the whole save is one transaction). The pieces are held
 * in the order picked. The read shows each piece's state now, the pure-gold total (an integer sum
 * of gross minus stone units, turned into four-decimal grams once) and the line "no price shown".
 * No price or value field exists. Draft edits are not audited; the send is (send-showcase.ts).
 * A save that carries an older version is refused (409); a sent showcase cannot be changed.
 */
import { BROADCAST_MESSAGES, type Audience, type contract, DomainError, SHOWCASE_NO_PRICE_LINE, unitsToGrams } from '@goldsmith/shared';
import { ApiError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { inStockPieceIds } from './broadcast-draft.js';
import {
  nextShowcaseCode,
  readShowcaseRow,
  replaceShowcasePieces,
  SHOWCASE_CONFLICT,
  showcasePieces,
  showcaseStatusOf,
} from './showcase-store.js';
export const createShowcaseDraft: Handler<typeof contract.createShowcaseDraft> = async (tx, ctx, input) => {
  const pieceIds = await inStockPieceIds(tx.client, ctx.shop, input.pieceIds);
  const code = await nextShowcaseCode(tx.client, ctx.shop, ctx.at);
  const { rows } = await tx.client.query<{ id: string }>(
    `insert into showcases (shop_id, code, created_by_user_id) values ($1, $2, $3) returning id`,
    [ctx.shop.shopId, code, ctx.by.id],
  );
  await replaceShowcasePieces(tx.client, ctx.shop, rows[0].id, pieceIds);
  return { ok: true, id: code };
};
export const updateShowcaseDraft: Handler<typeof contract.updateShowcaseDraft> = async (tx, ctx, input) => {
  const showcase = await readShowcaseRow(tx.client, ctx.shop, input.showcaseId, true);
  if (showcase.sent_at !== null) throw new DomainError(BROADCAST_MESSAGES.showcaseAlreadySent);
  if (showcase.version !== input.version) throw new ApiError('conflict', SHOWCASE_CONFLICT);
  const pieceIds = await inStockPieceIds(tx.client, ctx.shop, input.pieceIds);
  await replaceShowcasePieces(tx.client, ctx.shop, showcase.id, pieceIds);
  // The version moves on every save (the bump_version trigger), so a screen holding an older one is refused.
  const { rows } = await tx.client.query<{ version: number }>(
    'update showcases set created_by_user_id = created_by_user_id where shop_id = $1 and id = $2 returning version',
    [ctx.shop.shopId, showcase.id],
  );
  return { ok: true, version: rows[0].version };
};
export const readShowcaseDraft: Handler<typeof contract.readShowcaseDraft> = async (tx, ctx, input) => {
  const showcase = await readShowcaseRow(tx.client, ctx.shop, input.showcaseId);
  const pieces = await showcasePieces(tx.client, ctx.shop, showcase.id);
  const customer =
    showcase.customer_id === null
      ? null
      : (
          await tx.client.query<{ code: string; name: string }>('select code, name from customers where shop_id = $1 and id = $2', [
            ctx.shop.shopId,
            showcase.customer_id,
          ])
        ).rows[0];
  return {
    ok: true,
    id: showcase.code,
    status: showcaseStatusOf(showcase),
    version: showcase.version,
    pieces: pieces.map((p) => ({
      id: p.tag_no,
      name: p.name,
      purity: p.purity,
      pureGoldG: unitsToGrams(p.pure_units),
      photoFileId: p.photo_file_id,
      status: p.status,
      style: p.style,
      collection: p.collection,
    })),
    totalPureGoldG: unitsToGrams(pieces.reduce((n, p) => n + p.pure_units, 0)),
    noPriceLine: SHOWCASE_NO_PRICE_LINE,
    audience: showcase.audience_group as Audience | null,
    customer: customer ? { id: customer.code, name: customer.name } : null,
    linkExpiresAt: showcase.link_expires_at?.toISOString() ?? null,
    linkRevokedAt: showcase.revoked_at?.toISOString() ?? null,
  };
};
