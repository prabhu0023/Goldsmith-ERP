/**
 * Read Reorder draft (EP-19-S13, G3): "Order another" on a sold-out design. It returns the design,
 * its category and style, and the maker of the design's latest piece, and stores nothing. A
 * design that is not sold out (EP-15-S11) is refused on `designId`. A maker who has been
 * deactivated is left out with a note, so staff pick another. No weight is returned (BR-19-8, D9).
 */
import { type contract, karigarInactiveMessage, notSoldOutMessage, REFERENCE_MESSAGES } from '@goldsmith/shared';
import { SOLD_OUT_SQL } from '../designs/design-store.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';

interface DesignRow {
  id: string;
  code: string;
  name: string;
  category_code: string;
  category_name: string;
  style_code: string;
  style_name: string;
  sold_out: boolean;
}

export const readReorderDraft: Handler<typeof contract.readReorderDraft> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<DesignRow>(
    `select d.id, d.code, d.name, c.code as category_code, c.name as category_name,
            s.code as style_code, s.name as style_name, ${SOLD_OUT_SQL} as sold_out
       from designs d
       join categories c on c.id = d.category_id
       join styles s on s.id = d.style_id
      where d.shop_id = $1 and d.code = $2`,
    [ctx.shop.shopId, input.designId],
  );
  const design = rows[0];
  if (!design) throw new ValidationError('designId', REFERENCE_MESSAGES.unknown('design'));
  if (!design.sold_out) throw new ValidationError('designId', notSoldOutMessage(design.name));
  const maker = await tx.client.query<{ code: string | null; name: string | null; status: string | null }>(
    `select k.code, k.name, k.status
       from pieces p
       left join karigars k on k.shop_id = p.shop_id and k.id = p.made_by_id
      where p.shop_id = $1 and p.design_id = $2
      order by coalesce(p.sold_at, p.in_stock_at, p.tagged_at) desc nulls last, p.id desc
      limit 1`,
    [ctx.shop.shopId, design.id],
  );
  const k = maker.rows[0];
  const active = k?.code != null && k.status === 'active';
  return {
    ok: true,
    draft: {
      designId: design.code,
      title: design.name,
      category: { id: design.category_code, name: design.category_name },
      style: { id: design.style_code, name: design.style_name },
      karigar: active ? { id: k.code as string, name: k.name as string } : null,
      karigarNote: k?.code != null && !active ? karigarInactiveMessage(k.name as string) : null,
    },
  };
};
