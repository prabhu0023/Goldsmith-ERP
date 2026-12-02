/**
 * List Designs (EP-15-S10, S11): designs by code, with the same counts as Read Design. `name`
 * matches part of the name ignoring case and `styleId` one style, so a form can suggest the
 * design for a piece from its name and style (G3: the link itself is set by hand).
 */
import type { contract } from '@goldsmith/shared';
import { clampPageSize } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { decodeTextCursor, encodeTextCursor } from '../users/text-cursor.js';
import { DESIGN_SELECT, type DesignViewRow, toDesignItem } from './design-store.js';
export const listDesigns: Handler<typeof contract.listDesigns> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  const where = ['d.shop_id = $1'];
  if (input.name !== undefined) {
    params.push(`%${input.name.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    where.push(`d.name ilike $${params.length}`);
  }
  if (input.styleId !== undefined) {
    params.push(input.styleId);
    where.push(`s.code = $${params.length}`);
  }
  if (input.status !== undefined) {
    params.push(input.status);
    where.push(`d.status = $${params.length}`);
  }
  if (input.cursor !== undefined) {
    const [code, id] = decodeTextCursor(input.cursor);
    params.push(code, id);
    where.push(`(d.code, d.id) > ($${params.length - 1}, $${params.length}::uuid)`);
  }
  params.push(pageSize + 1);
  const { rows } = await tx.client.query<DesignViewRow>(
    `${DESIGN_SELECT} where ${where.join(' and ')} order by d.code, d.id limit $${params.length}`,
    params,
  );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last ? encodeTextCursor([last.code, last.id]) : null;
  return { ok: true, items: page.map(toDesignItem), nextCursor, pageSize };
};
