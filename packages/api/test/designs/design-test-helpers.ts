/** Set-up for the design master tests (EP-15-S10, S11): the karigar harness plus list entries. */
import { insertScoped } from '../../src/db/shop-context.js';
import { type KarigarHarness, startKarigarHarness } from '../karigars/karigar-test-helpers.js';
import { addEntry } from '../reference/reference-test-helpers.js';
export interface DesignHarness extends KarigarHarness {
  /** List entry uuids by code. */
  entries: Record<string, string>;
}
export async function startDesignHarness(): Promise<DesignHarness> {
  const h = await startKarigarHarness();
  const entries: Record<string, string> = {
    'CAT-001': await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-001', name: 'Temple Haram' }),
    'CAT-004': await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-004', name: 'Meenakari Pendant' }),
    'CAT-006': await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-006', name: 'Kasu Mala', status: 'retired' }),
    'STY-002': await addEntry(h.pool, h.shop, 'styles', { code: 'STY-002', name: 'Temple' }),
    'STY-005': await addEntry(h.pool, h.shop, 'styles', { code: 'STY-005', name: 'Antique' }),
    'STY-007': await addEntry(h.pool, h.shop, 'styles', { code: 'STY-007', name: 'Meenakari' }),
    'STY-009': await addEntry(h.pool, h.shop, 'styles', { code: 'STY-009', name: 'Polki', status: 'retired' }),
  };
  return Object.assign(h, { entries });
}
export interface PieceFixture {
  tagNo: string;
  name?: string;
  status?: 'draft' | 'in_stock' | 'billed' | 'scrapped';
  designId?: string | null;
  inStockAt?: string | null;
  categoryId?: string | null;
  styleId?: string | null;
}
/** Insert a piece (48.65 g gross, 7.06 g stone); returns its uuid. */
export async function addDesignPiece(h: DesignHarness, piece: PieceFixture): Promise<string> {
  const inStockAt = piece.inStockAt !== undefined ? piece.inStockAt : piece.status === 'draft' ? null : '2026-07-10T05:00:00Z';
  const row = await insertScoped<{ id: string }>(h.pool, h.shop, 'pieces', {
    tag_no: piece.tagNo,
    name: piece.name ?? 'Test piece',
    gross_units: 486_500,
    stone_units: 70_600,
    status: piece.status ?? 'in_stock',
    design_id: piece.designId ?? null,
    category_id: piece.categoryId ?? null,
    style_id: piece.styleId ?? null,
    in_stock_at: inStockAt === null ? null : new Date(inStockAt),
  });
  return row.id;
}
/** Insert a design directly; returns its uuid. */
export async function addDesign(
  h: DesignHarness,
  design: { code: string; name: string; categoryId?: string; styleId?: string; status?: 'active' | 'retired' },
): Promise<string> {
  const row = await insertScoped<{ id: string }>(h.pool, h.shop, 'designs', {
    code: design.code,
    name: design.name,
    category_id: h.entries[design.categoryId ?? 'CAT-004'],
    style_id: h.entries[design.styleId ?? 'STY-005'],
    status: design.status ?? 'active',
  });
  return row.id;
}
/** The design uuid by code. */
export async function designUuid(h: DesignHarness, code: string): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>('select id from designs where shop_id = $1 and code = $2', [h.shop.shopId, code]);
  return rows[0].id;
}
