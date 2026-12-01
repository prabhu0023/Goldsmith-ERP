/**
 * Set Piece design (EP-15-S10 AC2): owner or staff point a piece at a design, or at none, with
 * the piece version they read. Only `design_id` changes: the piece's own category, style and
 * weights stay as typed (BR-15-1). A retired design is refused for a piece that does not already
 * point at it. One `piece_design_set` entry with the design codes before and after.
 */
import { type contract, DomainError, normaliseTagNumber } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { auditNoChange } from '../audit/audited-operation.js';
import { StaleWriteError, updateVersioned } from '../db/versioned.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
export const setPieceDesign: Handler<typeof contract.setPieceDesign> = async (tx, ctx, input) => {
  const tagNo = normaliseTagNumber(input.tagNo);
  const { rows } = await tx.client.query<{ id: string; version: number; design_id: string | null; design_code: string | null }>(
    `select p.id, p.version, p.design_id, d.code as design_code
       from pieces p left join designs d on d.id = p.design_id
      where p.shop_id = $1 and p.tag_no = $2 for update of p`,
    [ctx.shop.shopId, tagNo],
  );
  const piece = rows[0];
  if (!piece) throw new NotFoundError('Piece', tagNo);
  if (piece.version !== input.version) throw new StaleWriteError('Piece', tagNo, input.version);
  let designId: string | null = null;
  if (input.designId !== null) {
    const found = await tx.client.query<{ id: string; name: string; status: string }>(
      'select id, name, status from designs where shop_id = $1 and code = $2 for share',
      [ctx.shop.shopId, input.designId],
    );
    const design = found.rows[0];
    if (!design) throw new NotFoundError('Design', input.designId);
    if (design.status !== 'active' && design.id !== piece.design_id) {
      throw new DomainError(`${design.name} is retired. Pick another design.`);
    }
    designId = design.id;
  }
  if (designId === piece.design_id) {
    auditNoChange(tx.client);
    return { ok: true };
  }
  await updateVersioned(tx.client, ctx.shop, { table: 'pieces', id: piece.id, expectedVersion: input.version, set: { design_id: designId } });
  await auditChange(tx, ctx, {
    kind: 'piece_design_set',
    entityId: tagNo,
    ref: tagNo,
    summary: input.designId === null ? `Piece ${tagNo} taken off design ${piece.design_code}` : `Piece ${tagNo} set to design ${input.designId}`,
    before: { designId: piece.design_code },
    after: { designId: input.designId },
  });
  return { ok: true };
};
