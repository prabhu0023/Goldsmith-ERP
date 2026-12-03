/**
 * Create and Update Broadcast draft (EP-34-S5). A draft holds the audience, the template (whose
 * fixed text is copied into the message; the text is not editable, Option A) and the attached
 * pieces in order. Only `in_stock` pieces may be attached: any other tag, sold or unknown, is
 * refused with "<tag> is not in stock, so it cannot be shown." and the draft stays as it was (the
 * whole save is one transaction). Attaching holds nothing; a piece stays sellable. The draft is
 * versioned: a save that carries an older version is refused (409) and nothing is overwritten.
 * Draft edits are not audited; the send and the schedule are.
 */
import { BROADCAST_MESSAGES, type contract, DomainError } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import { ApiError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { nextBroadcastCode, pickerTemplateByCode, readBroadcastRow } from './broadcast-store.js';

const CONFLICT = 'Someone else changed this broadcast. Reload and try again.';
const BAD_TEMPLATE = 'Pick a message from the list.';

/** The ids of the tags, in order and without repeats; any piece not in stock is refused by its tag. */
async function inStockPieceIds(client: pg.PoolClient, shop: ShopContext, tags: readonly string[]): Promise<string[]> {
  const unique = [...new Set(tags)];
  if (unique.length === 0) return [];
  const { rows } = await client.query<{ id: string; tag_no: string }>(
    `select id, tag_no from pieces where shop_id = $1 and tag_no = any($2::text[]) and status = 'in_stock'`,
    [shop.shopId, unique],
  );
  const byTag = new Map(rows.map((r) => [r.tag_no, r.id]));
  const missing = unique.find((t) => !byTag.has(t));
  if (missing !== undefined) throw new DomainError(BROADCAST_MESSAGES.notInStock(missing));
  return unique.map((t) => byTag.get(t) as string);
}

async function replacePieces(client: pg.PoolClient, shop: ShopContext, broadcastId: string, pieceIds: readonly string[]): Promise<void> {
  await client.query('delete from broadcast_pieces where shop_id = $1 and broadcast_id = $2', [shop.shopId, broadcastId]);
  for (const [position, pieceId] of pieceIds.entries()) {
    await client.query('insert into broadcast_pieces (shop_id, broadcast_id, piece_id, position) values ($1, $2, $3, $4)', [
      shop.shopId,
      broadcastId,
      pieceId,
      position,
    ]);
  }
}

export const createBroadcastDraft: Handler<typeof contract.createBroadcastDraft> = async (tx, ctx, input) => {
  const template = input.templateId === undefined ? undefined : await pickerTemplateByCode(tx.client, ctx.shop, input.templateId);
  if (input.templateId !== undefined && !template) throw new ValidationError('templateId', BAD_TEMPLATE);
  const pieceIds = await inStockPieceIds(tx.client, ctx.shop, input.pieceIds ?? []);
  const code = await nextBroadcastCode(tx.client, ctx.shop, ctx.at);
  const { rows } = await tx.client.query<{ id: string }>(
    `insert into broadcasts (shop_id, code, audience, message, template_id, status, created_by_user_id)
     values ($1, $2, $3, $4, $5, 'draft', $6) returning id`,
    [ctx.shop.shopId, code, input.audience, template?.text ?? null, template?.id ?? null, ctx.by.id],
  );
  await replacePieces(tx.client, ctx.shop, rows[0].id, pieceIds);
  return { ok: true, id: code };
};

export const updateBroadcastDraft: Handler<typeof contract.updateBroadcastDraft> = async (tx, ctx, input) => {
  const draft = await readBroadcastRow(tx.client, ctx.shop, input.broadcastId, true);
  if (draft.status !== 'draft') throw new DomainError(BROADCAST_MESSAGES.alreadySent);
  if (draft.version !== input.version) throw new ApiError('conflict', CONFLICT);
  const template = input.templateId === undefined ? undefined : await pickerTemplateByCode(tx.client, ctx.shop, input.templateId);
  if (input.templateId !== undefined && !template) throw new ValidationError('templateId', BAD_TEMPLATE);
  const pieceIds = input.pieceIds === undefined ? undefined : await inStockPieceIds(tx.client, ctx.shop, input.pieceIds);
  // The update always runs, so the version moves on whatever changed (the bump_version trigger).
  const { rows } = await tx.client.query<{ version: number }>(
    `update broadcasts
        set audience = $3, message = $4, template_id = $5
      where shop_id = $1 and id = $2
      returning version`,
    [
      ctx.shop.shopId,
      draft.id,
      input.audience ?? draft.audience,
      template ? template.text : draft.message,
      template ? template.id : draft.template_id,
    ],
  );
  if (pieceIds !== undefined) await replacePieces(tx.client, ctx.shop, draft.id, pieceIds);
  return { ok: true, version: rows[0].version };
};
