import { APPROVAL_MESSAGES, gramsToUnits, type OperationResult, scannedTagNumber, unitsToGrams } from '@goldsmith/shared';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import { defineAction } from '../../query/action-controller';
import { defineQuery, type QueryError, type QuerySnapshot } from '../../query/query-client';
import { useQueryClient } from '../../query/QueryProvider';
import { fmtAuditTime } from '@goldsmith/shared';
import { JUST_NOW_MS, pieceQuery, type PieceFacts } from './stock-queries';
/**
 * The reads and the action of the stock-out screen (EP-26-S4 to S7, S11, S13). The tag lookup is
 * the EP-22 `readPiece` (`pieceQuery`); the seller picker, the recent list, one record and today's
 * figures are the EP-26 reads. Weights stay the server's four-decimal gram strings; the total of
 * the list is an integer sum of stored units, never a float (EP-26-S5).
 */
/** Sellers are the active staff and the owner of one shop: one page holds them all. */
export const SELLERS_PAGE_SIZE = 200;
/** "Recently recorded" shows the newest few. */
export const RECENT_PAGE_SIZE = 4;
export const sellersQuery = defineQuery({ op: 'listSellers', input: { pageSize: SELLERS_PAGE_SIZE } });
export const recentStockOutsQuery = defineQuery({ op: 'listStockOuts', input: { pageSize: RECENT_PAGE_SIZE } });
export const stockOutTodayQuery = defineQuery({ op: 'readStockOutToday', input: {} });
/** One sale record; `id` null reads nothing. */
export const stockOutQuery = (id: string | null) =>
  defineQuery({ op: 'readStockOut', input: { stockOutId: id ?? '' }, enabled: id !== null });
/** The lead a sale is for (EP-30): its title, customer name and customer code; empty reads nothing. */
export const saleLeadQuery = (leadId: string) => defineQuery({ op: 'readLead', input: { leadId }, enabled: leadId !== '' });
/** Customers whose name or phone matches what was typed; empty reads nothing. */
export const CUSTOMER_PAGE_SIZE = 20;
export const customerSearchQuery = (search: string) =>
  defineQuery({ op: 'listCustomers', input: { search, pageSize: CUSTOMER_PAGE_SIZE }, enabled: search.trim() !== '' });
/** Taking the pieces out refreshes every read the sale changes (EP-26-S7, S11, S13); a sale for a lead also its routing and the lead lists. */
export const stockOutAction = defineAction({
  op: 'stockOut',
  affects: (input) => [
    { op: 'listStockOuts' },
    { op: 'readStockOutToday' },
    { op: 'readStockTotals' },
    { op: 'listPieces' },
    { op: 'readRailBadges' },
    ...(input.leadId ? [{ op: 'readLeadRouting' as const }, { op: 'listLeadLineMatches' as const }, { op: 'readLead' as const }, { op: 'listLeads' as const }] : []),
    ...(input.leadId || input.customerId ? [{ op: 'listCustomers' as const }] : []),
    // A sale from a memo settles its lines: the memo reads, the figures and the owner's queue follow.
    ...(input.approvalId
      ? [{ op: 'listApprovals' as const }, { op: 'readApproval' as const }, { op: 'readPiece' as const }, { op: 'readShowcaseFigures' as const }, { op: 'readOwnerQueue' as const }]
      : []),
    // A sale from an estimate marks it sold: the estimate lists and its sheet follow.
    ...(input.estimateId ? [{ op: 'listEstimates' as const }, { op: 'readEstimate' as const }] : []),
  ],
});
/**
 * What the stock-out action sends. A memo sale sends the memo code and nothing about a customer or
 * lead (the server takes the customer from the memo); an estimate sale sends the estimate code and
 * nothing about a customer or lead either (the customer is the estimate's); any other sale sends its
 * lead and customer.
 */
export function saleInput(a: {
  tagNos: readonly string[];
  sellerId: string;
  reference: string;
  invoiceNo: string;
  leadId: string;
  approvalId: string;
  customerId: string | null;
  estimateId?: string;
}) {
  const { tagNos, sellerId, reference, invoiceNo } = a;
  return {
    tagNos: [...tagNos],
    sellerId,
    reference,
    invoiceNo,
    ...(a.estimateId
      ? { estimateId: a.estimateId }
      : a.approvalId
        ? { approvalId: a.approvalId }
        : { ...(a.leadId ? { leadId: a.leadId } : {}), ...(a.customerId ? { customerId: a.customerId } : {}) }),
  };
}
/** The tags a lead sale opens with: the `tags` route param, comma separated. */
export const tagsParam = (tags: string | undefined): string[] =>
  (tags ?? '')
    .split(',')
    .map((t) => normalizeTag(t))
    .filter((t) => t !== '');
export type SellerOption = OperationResult<'listSellers'>['items'][number];
export type StockOutCard = OperationResult<'listStockOuts'>['items'][number];
export type StockOutRecord = OperationResult<'readStockOut'>['stockOut'];
/** A typed or scanned tag: trimmed and upper case (EP-26-S4). The barcode's digits-only form (05260001) becomes TAG-0526-0001. */
export const normalizeTag = (text: string): string => scannedTagNumber(text);
export const pieceWord = (n: number): string => `${n} ${n === 1 ? 'piece' : 'pieces'}`;
/** The integer sum of four-decimal gram strings, as a gram string; null when one is not a weight. */
export function sumPureGold(grams: readonly string[]): string | null {
  let units = 0;
  for (const g of grams) {
    const parsed = gramsToUnits(g);
    if (!parsed.ok) return null;
    units += parsed.units;
  }
  return unitsToGrams(units);
}
/** "Done. 2 pieces · 54.1900 g pure gold are out and locked. Tax invoice INV-2026-0855." (EP-26-S7 AC1) */
export const doneLine = (r: Pick<StockOutRecord, 'pieceCount' | 'pureGoldG' | 'invoiceNo'>): string =>
  `Done. ${pieceWord(r.pieceCount)} · ${r.pureGoldG} g pure gold are out and locked. Tax invoice ${r.invoiceNo}.`;
/** "RV" for "Rajesh Verma": the first letter of the first two words. */
export const initialsOf = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
/** The picker's text: "RV · Rajesh Verma" (EP-26-S6 AC1). */
export const sellerLabel = (name: string): string => `${initialsOf(name)} · ${name}`;
const firstWord = (name: string): string => name.trim().split(/\s+/)[0] ?? name;
/** "2 pieces · 54.1900 g pure gold · sold by Rajesh · INV-2026-0855"; the invoice is left out until typed (EP-26-S5). */
export function footerLine(args: { count: number; pureGoldG: string; sellerName: string | null; invoiceNo: string }): string {
  const parts = [pieceWord(args.count), `${args.pureGoldG} g pure gold`];
  if (args.sellerName) parts.push(`sold by ${firstWord(args.sellerName)}`);
  if (args.invoiceNo.trim()) parts.push(args.invoiceNo.trim());
  return parts.join(' · ');
}
/** The line under the scan field when a tag cannot be added (EP-26-S4 AC3). */
export const NOT_FOUND_LINE = 'No piece with that tag.';
export const notInStockLine = (tagNo: string): string => `${tagNo} is not in stock.`;
/** A piece that is out on a memo cannot be sold on its own; it is sold from its memo. */
export const onApprovalLine = (tagNo: string): string => `${tagNo} is on approval. Sell it from its memo.`;
/** Why a piece cannot join the list: on approval (sold from its memo), not out on this memo, or not in stock. */
export const cannotJoinLine = (piece: Pick<PieceFacts, 'tagNo' | 'status'>, memo: boolean): string =>
  memo
    ? piece.status === 'in_stock'
      ? APPROVAL_MESSAGES.notOnMemo(piece.tagNo)
      : notInStockLine(piece.tagNo)
    : piece.status === 'on_approval'
      ? onApprovalLine(piece.tagNo)
      : notInStockLine(piece.tagNo);
type TagRead = { data?: { piece: PieceFacts }; error?: Pick<QueryError, 'code' | 'message'> };
/**
 * Whether a tag that was just read can join the list: found and `in_stock`, else the line to show.
 * Opened from a memo (`memo`), the pieces that can join are the ones out on approval instead.
 */
export function checkTag(read: TagRead, memo = false): { ok: true; tagNo: string } | { ok: false; line: string } {
  if (read.data) {
    const { piece } = read.data;
    if (piece.status === (memo ? 'on_approval' : 'in_stock')) return { ok: true, tagNo: piece.tagNo };
    return { ok: false, line: cannotJoinLine(piece, memo) };
  }
  if (read.error?.code === 'not_found') return { ok: false, line: NOT_FOUND_LINE };
  return { ok: false, line: read.error?.message ?? 'Could not look that tag up. Try again.' };
}
/** "TAG-8841 was sold by Rajesh Verma just now." (EP-26-S11 AC2); the shop time once it is older than a minute. */
export function soldElsewhereLine(piece: Pick<PieceFacts, 'tagNo' | 'soldBy' | 'soldAt'>, serverNow: number): string {
  const who = piece.soldBy ? `was sold by ${piece.soldBy}` : 'was sold';
  const at = piece.soldAt === null ? null : Date.parse(piece.soldAt);
  const when = at === null || serverNow - at < JUST_NOW_MS ? 'just now' : `on ${fmtAuditTime(at)}`;
  return `${piece.tagNo} ${who} ${when}.`;
}
/**
 * Every row of the draft list, read by tag. Pieces no longer in stock come out in `gone` (a billed
 * one names who sold it); a tag whose read failed comes out in `problems` with its line.
 */
export function splitRows(tags: readonly string[], reads: Readonly<Record<string, TagRead | undefined>>, memo = false) {
  const listed: PieceFacts[] = [];
  const loading: string[] = [];
  const gone: PieceFacts[] = [];
  const problems: { tagNo: string; line: string }[] = [];
  for (const tag of tags) {
    const read = reads[tag];
    const piece = read?.data?.piece;
    if (piece) (piece.status === (memo ? 'on_approval' : 'in_stock') ? listed : gone).push(piece);
    else if (read?.error) {
      const verdict = checkTag(read, memo);
      problems.push({ tagNo: tag, line: verdict.ok ? '' : verdict.line });
    }
    else loading.push(tag);
  }
  return { listed, loading, gone, problems };
}
/**
 * The live read of every tag on the list. Each tag is its own `readPiece` entry, so a
 * "Piece billed" event refetches the rows it names and nothing else (EP-26-S11).
 */
export function usePieceReads(tags: readonly string[]): Record<string, QuerySnapshot<OperationResult<'readPiece'>>> {
  const client = useQueryClient();
  const defs = tags.map((t) => pieceQuery(t));
  const defsRef = useRef(defs);
  defsRef.current = defs;
  const cache = useRef<QuerySnapshot<OperationResult<'readPiece'>>[]>([]);
  const keys = defs.map((d) => d.key).join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows are identified by their keys; `defsRef` holds the current definitions
  const subscribe = useCallback(
    (listener: () => void) => {
      const offs = defsRef.current.map((d) => client.subscribe(d, listener));
      return () => {
        for (const off of offs) off();
      };
    },
    [client, keys],
  );
  const getSnapshot = () => {
    const next = defsRef.current.map((d) => client.getSnapshot(d));
    const same = next.length === cache.current.length && next.every((s, i) => s === cache.current[i]);
    if (!same) cache.current = next;
    return cache.current;
  };
  const snapshots = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return Object.fromEntries(tags.map((t, i) => [t, snapshots[i]]));
}
