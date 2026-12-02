/**
 * Read Design (EP-15-S11): one design with its counts, computed on read. Owner and staff; a
 * karigar is refused by the permission check.
 */
import type { contract } from '@goldsmith/shared';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { DESIGN_SELECT, type DesignViewRow, toDesignItem } from './design-store.js';
export const readDesign: Handler<typeof contract.readDesign> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<DesignViewRow>(`${DESIGN_SELECT} where d.shop_id = $1 and d.code = $2`, [
    ctx.shop.shopId,
    input.designId,
  ]);
  if (!rows[0]) throw new NotFoundError('Design', input.designId);
  return { ok: true, design: toDesignItem(rows[0]) };
};
