import { gramsToUnits, type OperationInput, type OperationResult, unitsToGrams } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import { stockListInput } from '../stock/stock-queries';
/**
 * The reads and actions of the Sets screen. A set is read by its code and carries its own version,
 * so a `set.changed` event for a version already held changes nothing, and a piece event (a piece
 * sold or scrapped elsewhere) names a tag the set read does not hold, so it refetches the set and
 * the member's status is current. Weights and prices are not part of a set.
 */
export const SETS_PAGE_SIZE = 200;
export type SetItem = OperationResult<'listSets'>['items'][number];
export type SetRecord = OperationResult<'readSet'>['set'];
export type SetMember = SetRecord['members'][number];
/** The weight bands a person picks from, by the set's total pure gold. Bounds are inclusive and exact to 4 decimals. */
export const WEIGHT_RANGES = [
  { id: 'any', label: 'Any weight' },
  { id: 'under50', label: 'Under 50 g', maxPureG: '49.9999' },
  { id: '50to100', label: '50 to 100 g', minPureG: '50', maxPureG: '99.9999' },
  { id: '100to200', label: '100 to 200 g', minPureG: '100', maxPureG: '199.9999' },
  { id: 'over200', label: '200 g and over', minPureG: '200' },
] as const satisfies readonly { id: string; label: string; minPureG?: string; maxPureG?: string }[];
export type WeightRangeId = (typeof WEIGHT_RANGES)[number]['id'];
/** Every choice on the filter bar. Nothing is typed except the search words. */
export interface SetFilters {
  /** One set type by its code, or "" for every type. */
  typeId: string;
  /** One product (a category) by its code, or "" for any: only sets holding a piece of it. */
  categoryId: string;
  /** Part of the set name or code, the type, or a piece's tag or name. */
  text: string;
  range: WeightRangeId;
  /** Only the sets with a piece that is no longer in stock. */
  attention: boolean;
}
export const NO_FILTERS: SetFilters = { typeId: '', categoryId: '', text: '', range: 'any', attention: false };
/** The filters the server applies, as the listSets input. (`attention` is applied to the answer.) */
export function filterInput(f: SetFilters): Pick<OperationInput<'listSets'>, 'setTypeId' | 'categoryId' | 'q' | 'minPureG' | 'maxPureG'> {
  const range = WEIGHT_RANGES.find((r) => r.id === f.range);
  return {
    ...(f.typeId ? { setTypeId: f.typeId } : {}),
    ...(f.categoryId ? { categoryId: f.categoryId } : {}),
    ...(f.text.trim() ? { q: f.text.trim() } : {}),
    ...(range && 'minPureG' in range ? { minPureG: range.minPureG } : {}),
    ...(range && 'maxPureG' in range ? { maxPureG: range.maxPureG } : {}),
  };
}
/** Whether any filter narrows the list. */
export const isFiltered = (f: SetFilters): boolean => Object.keys(filterInput(f)).length > 0 || f.attention;
/** The sets of the answer the filters keep: with `attention`, only those with a piece out of stock. */
export const applyAttention = <T extends Pick<SetItem, 'unavailableCount'>>(items: readonly T[], f: SetFilters): T[] =>
  f.attention ? items.filter((s) => s.unavailableCount > 0) : [...items];
export const SORTS = [
  { id: 'newest', label: 'Newest first' },
  { id: 'heaviest', label: 'Heaviest first' },
  { id: 'lightest', label: 'Lightest first' },
  { id: 'name', label: 'Name A to Z' },
] as const;
export type SortId = (typeof SORTS)[number]['id'];
const unitsOf = (g: string): number => {
  const parsed = gramsToUnits(g);
  return parsed.ok ? parsed.units : 0;
};
/** The sets in the order asked for; the server's order (newest first) is kept for ties. */
export function sortSets<T extends Pick<SetItem, 'name' | 'pureGoldG'>>(items: readonly T[], sort: SortId): T[] {
  const list = [...items];
  if (sort === 'heaviest') return list.sort((a, b) => unitsOf(b.pureGoldG) - unitsOf(a.pureGoldG));
  if (sort === 'lightest') return list.sort((a, b) => unitsOf(a.pureGoldG) - unitsOf(b.pureGoldG));
  if (sort === 'name') return list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
}
export const setsQuery = (status: 'open' | 'sold', filters: SetFilters = NO_FILTERS) =>
  defineQuery({ op: 'listSets', input: { status, pageSize: SETS_PAGE_SIZE, ...filterInput(filters) } });
/** One set; `id` null reads nothing. */
export const setQuery = (id: string | null) =>
  defineQuery({ op: 'readSet', input: { setId: id ?? '' }, enabled: id !== null, versionsOf: (d) => ({ [d.set.id]: d.set.version }) });
const setReads = [{ op: 'listSets' as const }, { op: 'readSet' as const }, { op: 'listAuditEntries' as const }];
export const createSetAction = defineAction({ op: 'createSet', affects: () => setReads });
/** A piece moves in or out of a set: the sets and the piece drawers that name the set are read again. */
const pieceSetReads = [...setReads, { op: 'readPiece' as const }];
export const addPieceToSetAction = defineAction({ op: 'addPieceToSet', affects: () => pieceSetReads });
export const removePieceFromSetAction = defineAction({ op: 'removePieceFromSet', affects: () => pieceSetReads });
export const swapSetPieceAction = defineAction({ op: 'swapSetPiece', affects: () => pieceSetReads });
/** Selling a set refreshes every read the sale changes, as a stock-out does (EP-26). */
export const sellSetAction = defineAction({
  op: 'sellSet',
  affects: (input) => [
    ...pieceSetReads,
    { op: 'listStockOuts' },
    { op: 'readStockOutToday' },
    { op: 'readStockTotals' },
    { op: 'listPieces' },
    { op: 'readRailBadges' },
    ...(input.leadId ? [{ op: 'readLeadRouting' as const }, { op: 'listLeadLineMatches' as const }, { op: 'readLead' as const }, { op: 'listLeads' as const }] : []),
    ...(input.leadId || input.customerId ? [{ op: 'listCustomers' as const }] : []),
  ],
});
/** The set's pieces that are not in stock, in the order they were added. */
export const missingTags = (members: readonly Pick<SetMember, 'tagNo' | 'status'>[]): string[] =>
  members.filter((m) => m.status !== 'in_stock').map((m) => m.tagNo);
/** "Not in stock: TAG-1, TAG-2. Remove them or replace them, then sell the set." */
export const missingLine = (tags: readonly string[]): string =>
  `Not in stock: ${tags.join(', ')}. Remove ${tags.length === 1 ? 'it' : 'them'} or replace ${tags.length === 1 ? 'it' : 'them'}, then sell the set.`;
/** "3 pieces" / "1 piece". */
export const pieceCountWord = (n: number): string => `${n} ${n === 1 ? 'piece' : 'pieces'}`;
/** The words under a set in the list: "Bridal · 3 pieces · 1 not in stock" or "Bridal · 3 pieces · sold as SO-014". */
export const setLine = (s: Pick<SetItem, 'setType' | 'pieceCount' | 'unavailableCount' | 'status' | 'stockOutId'>): string =>
  [
    s.setType.name,
    pieceCountWord(s.pieceCount),
    s.status === 'sold' ? `sold as ${s.stockOutId ?? 'a stock-out'}` : s.unavailableCount > 0 ? `${s.unavailableCount} not in stock` : null,
  ]
    .filter(Boolean)
    .join(' · ');
/** Taking one of the set's own pictures off; the set and the sets page show the change. */
export const removeSetImageAction = defineAction({ op: 'deleteAttachment', affects: () => [...setReads] });
export type SetImage = SetRecord['images'][number];
/** The picture files a person may add: the same types every upload takes. */
export const PICTURE_ACCEPT = 'image/jpeg,image/png,image/webp';

/** The integer sum of four-decimal gram strings, as a gram string. */
export function sumG(grams: readonly string[]): string {
  let units = 0;
  for (const g of grams) {
    const parsed = gramsToUnits(g);
    if (parsed.ok) units += parsed.units;
  }
  return unitsToGrams(units);
}
export interface Totals {
  sets: number;
  pieces: number;
  grossG: string;
  pureGoldG: string;
}
export const totalsOf = (items: readonly Pick<SetItem, 'pieceCount' | 'grossG' | 'pureGoldG'>[]): Totals => ({
  sets: items.length,
  pieces: items.reduce((n, s) => n + s.pieceCount, 0),
  grossG: sumG(items.map((s) => s.grossG)),
  pureGoldG: sumG(items.map((s) => s.pureGoldG)),
});
/** "4 sets · 11 pieces · 512.3000 g on the scale · 441.8000 g pure gold" */
export const totalsLine = (t: Totals): string =>
  `${t.sets} ${t.sets === 1 ? 'set' : 'sets'} · ${pieceCountWord(t.pieces)} · ${t.grossG} g on the scale · ${t.pureGoldG} g pure gold`;
export interface SetGroup extends Totals {
  key: string;
  name: string;
  items: SetItem[];
}
/**
 * The sets grouped by set type, in the order of the owner's type list (a type no longer on it
 * after), each with the number of sets and pieces and the sum of their weights.
 */
export function groupSetsByType(items: readonly SetItem[], typeOrder: readonly string[]): SetGroup[] {
  const groups = new Map<string, SetGroup>();
  for (const s of items) {
    const g = groups.get(s.setType.id) ?? { key: s.setType.id, name: s.setType.name, items: [], sets: 0, pieces: 0, grossG: '0.0000', pureGoldG: '0.0000' };
    g.items.push(s);
    groups.set(s.setType.id, g);
  }
  const rank = (id: string) => (typeOrder.includes(id) ? typeOrder.indexOf(id) : typeOrder.length);
  return [...groups.values()]
    .sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name))
    .map((g) => ({ ...g, ...totalsOf(g.items) }));
}
export interface ProductGroup {
  product: string;
  members: SetMember[];
  pieces: number;
  grossG: string;
  pureGoldG: string;
}
export const NO_PRODUCT = 'No product recorded';
/** The pieces of a set grouped by product: the count and the sum of their weights; a piece with none last. */
export function groupMembersByProduct(members: readonly SetMember[]): ProductGroup[] {
  const groups = new Map<string, SetMember[]>();
  for (const m of members) groups.set(m.product ?? NO_PRODUCT, [...(groups.get(m.product ?? NO_PRODUCT) ?? []), m]);
  return [...groups.entries()]
    .sort(([a], [b]) => Number(a === NO_PRODUCT) - Number(b === NO_PRODUCT) || a.localeCompare(b))
    .map(([product, list]) => ({
      product,
      members: list,
      pieces: list.length,
      grossG: sumG(list.map((m) => m.grossG)),
      pureGoldG: sumG(list.map((m) => m.pureGoldG)),
    }));
}
/** "3 pieces · 107.3000 g on the scale · 93.1800 g pure gold" */
export const weightLine = (x: { pieces: number; grossG: string; pureGoldG: string }): string =>
  `${pieceCountWord(x.pieces)} · ${x.grossG} g on the scale · ${x.pureGoldG} g pure gold`;
/** The line under a card's name: "3 pieces · 1 not in stock" or "3 pieces · sold as SO-014". The type is on the line above it. */
export const cardLine = (s: Pick<SetItem, 'pieceCount' | 'unavailableCount' | 'status' | 'stockOutId'>): string =>
  [
    pieceCountWord(s.pieceCount),
    s.status === 'sold' ? `sold as ${s.stockOutId ?? 'a stock-out'}` : s.unavailableCount > 0 ? `${s.unavailableCount} not in stock` : null,
  ]
    .filter(Boolean)
    .join(' · ');
/** How many suggestions a picker shows at once. */
export const SUGGESTION_COUNT = 24;
/**
 * The pieces in stock that match what was typed (the tag anywhere in it, the HUID, the name), newest
 * first. Reads nothing until the picker is open.
 */
export const availableStockQuery = (term: string, enabled: boolean) =>
  defineQuery({ op: 'listPieces', input: { ...stockListInput('can_sell', term), anywhere: true }, enabled });
