/**
 * Create Broadcast from ageing alert (EP-34-S15), Owner only. The server reads the shop's ageing
 * threshold and takes the pieces itself from the ageing alert's query (listAgedInStockPieces):
 * only pieces in stock now, oldest first. The client sends nothing, so a piece sold since the card
 * loaded is simply not there. A draft carries at most BROADCAST_MAX_PIECES pieces; the tags of any
 * aged pieces beyond that are returned as `leftOutTags`. No audience is preselected (the draft's
 * audience stays empty until one is picked) and no message is chosen. Writes no audit entry: the
 * send is audited as broadcast_sent with the piece ids.
 */
import { BROADCAST_MAX_PIECES, BROADCAST_MESSAGES, type contract, DomainError } from '@goldsmith/shared';
import { listAgedInStockPieces } from '../decisions/read-ageing-alert.js';
import type { Handler } from '../pipeline/registry.js';
import { readShopSettings } from '../settings/settings-store.js';
import { replacePieces } from './broadcast-draft.js';
import { nextBroadcastCode } from './broadcast-store.js';

export const createBroadcastFromAgeingAlert: Handler<typeof contract.createBroadcastFromAgeingAlert> = async (tx, ctx) => {
  const { settings } = await readShopSettings(tx.client, ctx.shop);
  const aged = settings.ageingThresholdDays === null ? [] : await listAgedInStockPieces(tx.client, ctx.shop, ctx.at, settings.ageingThresholdDays);
  if (aged.length === 0) throw new DomainError(BROADCAST_MESSAGES.noneInStock);
  const kept = aged.slice(0, BROADCAST_MAX_PIECES);
  const code = await nextBroadcastCode(tx.client, ctx.shop, ctx.at);
  const { rows } = await tx.client.query<{ id: string }>(
    `insert into broadcasts (shop_id, code, audience, message, template_id, status, created_by_user_id)
     values ($1, $2, null, null, null, 'draft', $3) returning id`,
    [ctx.shop.shopId, code, ctx.by.id],
  );
  await replacePieces(
    tx.client,
    ctx.shop,
    rows[0].id,
    kept.map((p) => p.id),
  );
  return { ok: true, id: code, leftOutTags: aged.slice(BROADCAST_MAX_PIECES).map((p) => p.tag_no) };
};
