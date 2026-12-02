import { PIECE_STATE_WORDS, shopDate } from '@goldsmith/shared';
import type { FileSize, OperationInput, OperationResult, PieceState, StockFilter } from '@goldsmith/shared';
import { defineQuery } from '../../query/query-client';
/**
 * The reads of the stock screen (EP-22-S3 to S10). Pieces come from `listPieces` (one chain of
 * pages per chip and search term, with every chip's count), the header from `readStockTotals`,
 * the Sold out chip from `listSoldOutDesigns`, and the drawer from `readPiece`. Weights stay the
 * server's four-decimal gram strings: nothing here turns them into a float.
 */
/** The chips: three piece lists and the sold-out designs. */
export type StockChip = StockFilter | 'sold_out';
export const PIECE_PAGE_SIZE = 24;
export const SOLD_OUT_PAGE_SIZE = 24;
/** The listPieces input for a chip and a search term; an empty term is left out. */
export function stockListInput(filter: StockFilter, term: string): Omit<OperationInput<'listPieces'>, 'cursor'> {
  const q = term.trim();
  return { filter, pageSize: PIECE_PAGE_SIZE, ...(q ? { q } : {}) };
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
export type SoldOutCard = OperationResult<'listSoldOutDesigns'>['items'][number];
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
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The shop month (Asia/Kolkata) of a time: "July". */
export const shopMonth = (at: string): string => MONTHS[Number(shopDate(Date.parse(at)).slice(5, 7)) - 1];
/** "Asked for 4 times since July"; null when the design was never asked for (EP-22-S9). */
export function askedLine(askedCount: number, firstAskedAt: string | null): string | null {
  if (askedCount <= 0 || firstAskedAt === null) return null;
  return `Asked for ${askedCount} ${askedCount === 1 ? 'time' : 'times'} since ${shopMonth(firstAskedAt)}`;
}
/** "Order another from Vijay", or "Order another" when no active maker is named (EP-22-S9 AC5). */
export const orderAnotherLabel = (reorderFrom: SoldOutCard['reorderFrom']): string =>
  reorderFrom ? `Order another from ${reorderFrom.name.trim().split(/\s+/)[0]}` : 'Order another';
/** "1 day", "13 days". */
export const daysText = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;
/** A billed piece sold less than this long ago reads "just now" (EP-22-S7 AC2). */
export const JUST_NOW_MS = 60_000;
