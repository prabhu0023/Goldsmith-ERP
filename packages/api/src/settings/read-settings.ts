/**
 * Read Settings (EP-13-S1): every rule of the shop with its version, who changed it last and
 * when, and the shop's one location by name (D7; uuids never leave the server, so no id). Owner
 * and staff, by the central permission check. A missing row answers the seed defaults.
 */
import type { contract } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { readShopSettings } from './settings-store.js';

export const readSettings: Handler<typeof contract.readSettings> = async (tx, ctx) => {
  const stored = await readShopSettings(tx.client, ctx.shop);
  const { rows } = await tx.client.query<{ name: string }>('select name from locations where shop_id = $1', [
    ctx.shop.shopId,
  ]);
  return {
    ok: true,
    settings: stored.settings,
    leadSlaCounting: stored.leadSlaCounting,
    version: stored.version,
    updatedAt: stored.updatedAt?.toISOString() ?? null,
    updatedBy: stored.updatedBy,
    location: { name: rows[0]?.name ?? 'Main shop' },
  };
};
