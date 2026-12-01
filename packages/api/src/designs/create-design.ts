/**
 * Create Design (EP-15-S10): owner or staff add a design by hand (G3 decided). Category and style
 * must be active list entries; the maker, when given, an existing karigar; each image a file the
 * caller may read (EP-09-S6). The code comes from the shop's counter (DS-001). A design has no
 * weight field (BR-15-1). One `design_added` entry in the same transaction.
 */
import { type contract, KARIGAR_MESSAGES } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { readableFile } from '../files/file-access.js';
import type { FileLog } from '../files/store-file.js';
import type { Handler } from '../pipeline/registry.js';
import { resolveReference } from '../reference/reference-store.js';
import { cleanDesignName, replaceDesignImages, resolveMaker } from './design-store.js';
export function createCreateDesign(log: FileLog): Handler<typeof contract.createDesign> {
  return async (tx, ctx, input) => {
    const name = cleanDesignName(input.name);
    const categoryId = await resolveReference(tx, ctx.shop, 'categories', input.categoryId, { field: 'categoryId' });
    const styleId = await resolveReference(tx, ctx.shop, 'styles', input.styleId, { field: 'styleId' });
    const makerId =
      input.makerKarigarId === undefined ? null : await resolveMaker(tx, ctx.shop, input.makerKarigarId, KARIGAR_MESSAGES.noKarigar);
    const imageCodes = input.imageFileIds ?? [];
    const files = [];
    for (const code of imageCodes) files.push(await readableFile(tx.client, ctx.shop, ctx.by, code, log));
    const code = await nextCode(tx.client, ctx.shop, { table: 'designs', prefix: 'DS' });
    const { rows } = await tx.client.query<{ id: string }>(
      `insert into designs (shop_id, code, name, category_id, style_id, maker_karigar_id)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [ctx.shop.shopId, code, name, categoryId, styleId, makerId],
    );
    await replaceDesignImages(tx, ctx.shop, rows[0].id, files.map((f) => f.id));
    await auditChange(tx, ctx, {
      kind: 'design_added',
      entityId: code,
      ref: code,
      summary: `Design ${code} ${name} added`,
      before: null,
      after: {
        name,
        categoryId: input.categoryId,
        styleId: input.styleId,
        makerKarigarId: input.makerKarigarId ?? null,
        imageFileIds: files.map((f) => f.code),
        status: 'active',
      },
    });
    return { ok: true, id: code };
  };
}
