/**
 * Update Design (EP-15-S10 AC4): the owner renames a design, changes its category, style, maker
 * or images, retires or reactivates it, with the version they read. A key left out keeps its
 * value. An unchanged retired category or style stays valid; a changed one must be active.
 * Pieces keep their design_id. Saving what is stored changes nothing and writes no entry;
 * otherwise one `design_edited`, or `design_retired` when it is retired.
 */
import { type contract, KARIGAR_MESSAGES } from '@goldsmith/shared';
import { auditChange, changedFields } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import { readableFile } from '../files/file-access.js';
import type { FileLog } from '../files/store-file.js';
import type { Handler } from '../pipeline/registry.js';
import { resolveReference } from '../reference/reference-store.js';
import {
  assertDesignVersion,
  cleanDesignName,
  loadDesignForUpdate,
  readDesignImageCodes,
  replaceDesignImages,
  resolveMaker,
} from './design-store.js';
async function codeOf(tx: Parameters<Handler<typeof contract.updateDesign>>[0], table: string, id: string | null): Promise<string | null> {
  if (id === null) return null;
  const { rows } = await tx.client.query<{ code: string }>(`select code from ${table} where id = $1`, [id]);
  return rows[0]?.code ?? null;
}
export function createUpdateDesign(log: FileLog): Handler<typeof contract.updateDesign> {
  return async (tx, ctx, input) => {
    const design = await loadDesignForUpdate(tx, ctx.shop, input.designId);
    assertDesignVersion(design, input.version);
    const imageCodes = await readDesignImageCodes(tx.client, design.id);
    const before = {
      name: design.name,
      categoryId: await codeOf(tx, 'categories', design.category_id),
      styleId: await codeOf(tx, 'styles', design.style_id),
      makerKarigarId: await codeOf(tx, 'karigars', design.maker_karigar_id),
      imageFileIds: imageCodes,
      status: design.status,
    };
    const name = input.name === undefined ? design.name : cleanDesignName(input.name);
    const categoryId =
      input.categoryId === undefined
        ? design.category_id
        : await resolveReference(tx, ctx.shop, 'categories', input.categoryId, { field: 'categoryId', existingId: design.category_id });
    const styleId =
      input.styleId === undefined
        ? design.style_id
        : await resolveReference(tx, ctx.shop, 'styles', input.styleId, { field: 'styleId', existingId: design.style_id });
    let makerId = design.maker_karigar_id;
    if (input.makerKarigarId === null) makerId = null;
    else if (input.makerKarigarId !== undefined) makerId = await resolveMaker(tx, ctx.shop, input.makerKarigarId, KARIGAR_MESSAGES.noKarigar);
    let files: Array<{ id: string; code: string }> | null = null;
    if (input.imageFileIds !== undefined) {
      files = [];
      for (const code of input.imageFileIds) files.push(await readableFile(tx.client, ctx.shop, ctx.by, code, log));
    }
    const status = input.status ?? design.status;
    const after = {
      name,
      categoryId: input.categoryId ?? before.categoryId,
      styleId: input.styleId ?? before.styleId,
      makerKarigarId: input.makerKarigarId === undefined ? before.makerKarigarId : input.makerKarigarId,
      imageFileIds: files === null ? imageCodes : files.map((f) => f.code),
      status,
    };
    if (Object.keys(changedFields(before, after).after ?? {}).length === 0) {
      auditNoChange(tx.client);
      return { ok: true };
    }
    await tx.client.query(
      `update designs set name = $3, category_id = $4, style_id = $5, maker_karigar_id = $6, status = $7
        where shop_id = $1 and id = $2`,
      [ctx.shop.shopId, design.id, name, categoryId, styleId, makerId, status],
    );
    if (files !== null) await replaceDesignImages(tx, ctx.shop, design.id, files.map((f) => f.id));
    const retired = status === 'retired' && design.status !== 'retired';
    await auditChange(tx, ctx, {
      kind: retired ? 'design_retired' : 'design_edited',
      entityId: design.code,
      ref: design.code,
      summary: retired ? `Design ${design.code} ${name} retired` : `Design ${design.code} ${name} edited`,
      before,
      after,
    });
    return { ok: true };
  };
}
