import { ADDED_WITHIN, HUID_FILTERS, PIECE_STATE_WORDS, WEIGHT_BANDS } from '@goldsmith/shared';
import type { FileSize, OperationInput, OperationResult, PieceState, StockFilter } from '@goldsmith/shared';
import { defineQuery } from '../../query/query-client';
/**
 * The reads of the stock screen (EP-22-S3 to S10). Pieces come from `listPieces` (one chain of
 * pages per chip, search term and filters, with every chip's count), the header from `readStockTotals`,
 * and the drawer from `readPiece`. Weights stay the server's
 * four-decimal gram strings: nothing here turns them into a float.
 */
export const PIECE_PAGE_SIZE = 24;
/** The five filters of the stock list; an empty string means "Any". */
export interface StockFilters {
  category: string;
  purity: string;
  weight: string;
  within: string;
  huid: string;
}
export const NO_FILTERS: StockFilters = { category: '', purity: '', weight: '', within: '', huid: '' };
/** How many of the dropdowns are set. */
export const activeFilterCount = (f: StockFilters): number => Object.values(f).filter((v) => v !== '').length;
/** One set filter as the page shows it: the filter it belongs to and a short phrase such as "Purity: 22K". */
export interface ActiveFilter {
  key: keyof StockFilters;
  text: string;
}
const labelOf = (list: readonly { id: string; label: string }[], id: string): string => list.find((x) => x.id === id)?.label ?? id;
/** The set filters in a fixed order, each with the phrase its removable tag shows. */
export function activeFilters(f: StockFilters): ActiveFilter[] {
  const text: Record<keyof StockFilters, (v: string) => string> = {
    category: (v) => `Category: ${v}`,
    purity: (v) => `Purity: ${v}`,
    weight: (v) => `Pure gold: ${labelOf(WEIGHT_BANDS, v)}`,
    within: (v) => `Added: ${labelOf(ADDED_WITHIN, v)}`,
    huid: (v) => labelOf(HUID_FILTERS, v),
  };
  return (Object.keys(text) as (keyof StockFilters)[]).filter((k) => f[k] !== '').map((key) => ({ key, text: text[key](f[key]) }));
}
/** The options a data dropdown offers: the shop's values, plus the selected one when the list lacks it, so the select never goes blank. */
export const facetOptions = (list: readonly string[] | undefined, selected: string): string[] => {
  const values = list ?? [];
  return selected !== '' && !values.includes(selected) ? [...values, selected] : [...values];
};
/** The listPieces input for a chip, a search term and the filters; an empty term and an unset filter are left out. */
export function stockListInput(filter: StockFilter, term: string, filters: StockFilters = NO_FILTERS): Omit<OperationInput<'listPieces'>, 'cursor'> {
  const q = term.trim();
  const set = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== ''));
  return { filter, pageSize: PIECE_PAGE_SIZE, ...(q ? { q } : {}), ...set } as Omit<OperationInput<'listPieces'>, 'cursor'>;
}
export const stockTotalsQuery = defineQuery({ op: 'readStockTotals', input: {} });
/**
 * One piece for the drawer. An answer carrying an older version of the piece than the one held is
 * dropped, so a late event never brings back older data (EP-22-S7 AC5, EP-07-S2).
 */
export const pieceQuery = (tagNo: string) =>
  defineQuery({ op: 'readPiece', input: { tagNo }, versionsOf: (d) => ({ [d.piece.tagNo]: d.piece.version }) });
/** At most 50 files per readFileLinks call. */
export const LINKS_PER_CALL = 50;
/** Signed links for up to 50 photos; never fetches when there are none. */
export const photoLinksQuery = (fileIds: readonly string[], size: FileSize) =>
  defineQuery({
    op: 'readFileLinks',
    input: { files: fileIds.slice(0, LINKS_PER_CALL).map((fileId) => ({ fileId, size })) },
    enabled: fileIds.length > 0,
  });
/** fileId -> url from a readFileLinks answer. */
export const linksById = (data: OperationResult<'readFileLinks'> | undefined): Map<string, string> =>
  new Map((data?.links ?? []).map((l) => [l.fileId, l.url]));
export type PieceCard = OperationResult<'listPieces'>['items'][number];
export type StockCounts = OperationResult<'listPieces'>['counts'];
export type StockFacets = OperationResult<'listPieces'>['facets'];
export type PieceFacts = OperationResult<'readPiece'>['piece'];
/** A gram string with thousands grouped on its whole part: "1847.2000" -> "1,847.2000". No float. */
export function groupGrams(g: string): string {
  const [whole, frac] = g.trim().split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = sign ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${grouped}${frac === undefined ? '' : `.${frac}`}`;
}
/** "42 pieces you can sell · 1,847.2000 g pure gold on the floor" (EP-22-S10). */
export const totalsLine = (inStockCount: number, pureGoldG: string): string =>
  `${inStockCount} ${inStockCount === 1 ? 'piece' : 'pieces'} you can sell · ${groupGrams(pureGoldG)} g pure gold on the floor`;
/** The word a card shows: an in-stock piece is "In showcase" (BR-22-4, no held or reserved word). */
export const stateWord = (status: PieceState): string => (status === 'in_stock' ? 'In showcase' : PIECE_STATE_WORDS[status]);
/** "TAG-8841 · 22K · Kundan", leaving out a purity or style the piece has none of. */
export const tagLine = (tagNo: string, purity: string | null, style: string | null): string =>
  [tagNo, purity, style].filter((p): p is string => Boolean(p)).join(' · ');
/** "1 day", "13 days". */
export const daysText = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;
/** A billed piece sold less than this long ago reads "just now" (EP-22-S7 AC2). */
export const JUST_NOW_MS = 60_000;
