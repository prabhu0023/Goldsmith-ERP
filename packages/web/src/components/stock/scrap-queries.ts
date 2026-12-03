import { gramsToUnits, unitsToGrams } from '@goldsmith/shared';
import type { OperationResult } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import type { QueryRef } from '../../query/query-keys';
import { agoText, firstName } from './edit-queries';
import { daysText } from './stock-queries';
/**
 * The reads and actions of the scrap flow (EP-27): the drawer's "Ask to scrap", the `scrap-decision`
 * screen and its pick list (`pick=aged`). The server sends every weight as a four-decimal gram
 * string; the pool "after" figure is added on integer units of 0.0001 g, never on floats.
 */
export type ScrapItem = OperationResult<'readScrapRequest'>['request'];
export type AgedItem = OperationResult<'listAgedPieces'>['items'][number];
export const SCRAP_PAGE_SIZE = 50;
/** The owner's pending list (`listPendingScrapRequests`), oldest first. */
export const PENDING_SCRAP_INPUT = { pageSize: SCRAP_PAGE_SIZE } as const;
/** The pick list (`listAgedPieces`), oldest first. */
export const AGED_PIECES_INPUT = { pageSize: SCRAP_PAGE_SIZE } as const;
/** One request, for the owner or the person who asked. */
export const scrapRequestQuery = (requestId: string) => defineQuery({ op: 'readScrapRequest', input: { requestId } });
export const pendingScrapQuery = defineQuery({ op: 'listPendingScrapRequests', input: PENDING_SCRAP_INPUT });
export const agedPiecesQuery = defineQuery({ op: 'listAgedPieces', input: AGED_PIECES_INPUT });
/** The cached reads a new request changes: the piece leaves the floor and the owner's list grows. */
const requestAffects = (tagNo: string): QueryRef[] => [
  { op: 'readPiece', input: { tagNo } },
  { op: 'listPieces' },
  { op: 'readStockTotals' },
  { op: 'listPendingScrapRequests' },
  { op: 'listAgedPieces' },
  { op: 'readRailBadges' },
];
/** The reads a decision changes: the request, the stock and, for a scrap, the metal pool. */
const decisionAffects = (): QueryRef[] => [
  { op: 'readPiece' },
  { op: 'listPieces' },
  { op: 'readStockTotals' },
  { op: 'listPendingScrapRequests' },
  { op: 'readRailBadges' },
  { op: 'readScrapRequest' },
  { op: 'readPoolBalance' },
  { op: 'listPoolEntries' },
  { op: 'readCustodySummary' },
];
export const requestScrapAction = defineAction({ op: 'requestScrap', affects: (input) => requestAffects(input.tagNo), fallback: 'The request could not be sent.' });
export const ownerScrapAction = defineAction({ op: 'ownerScrap', affects: decisionAffects, fallback: 'The piece could not be marked as scrap.' });
export const ownerDeclineScrapAction = defineAction({ op: 'ownerDeclineScrap', affects: decisionAffects, fallback: 'The request could not be declined.' });
/** The pool after the piece is scrapped: "812.5800" and "78.4000" give "890.9800"; null when a weight is not one. */
export function poolAfterG(balanceUnits: number, pureGoldG: string): string | null {
  const gold = gramsToUnits(pureGoldG);
  return gold.ok ? unitsToGrams(balanceUnits + gold.units) : null;
}
/** "TAG-7701 · 22K · 108 days in stock", leaving out a purity or a day count the piece has none of. */
export const factsLine = (r: Pick<ScrapItem, 'tagNo' | 'purity' | 'daysInStock'>): string =>
  [r.tagNo, r.purity, r.daysInStock === null ? null : `${daysText(r.daysInStock)} in stock`].filter((p): p is string => Boolean(p)).join(' · ');
/** "Rajesh Verma asked 3 hours ago. The piece is off the floor until you decide." */
export function scrapAskedLine(r: Pick<ScrapItem, 'requestedBy' | 'requestedAt'>, now: number): string {
  const who = r.requestedBy?.name ?? 'Someone';
  return `${who} asked${r.requestedAt ? ` ${agoText(r.requestedAt, now)}` : ''}. The piece is off the floor until you decide.`;
}
/** "Why Rajesh asked". */
export const whyLabel = (r: Pick<ScrapItem, 'requestedBy'>): string => `Why ${r.requestedBy ? firstName(r.requestedBy.name) : 'they'} asked`;
/** "This request is already decided: marked as scrap." / "declined." */
export const decidedLine = (status: ScrapItem['status']): string => `This request is already decided: ${status === 'scrapped' ? 'marked as scrap' : 'declined'}.`;
/** "TAG-7701 · Temple Nakshi Haram · 108 days in stock · 78.4000 g pure gold". */
export const agedLine = (p: AgedItem): string => `${p.tagNo} · ${p.name} · ${daysText(p.daysInStock)} in stock · ${p.pureGoldG} g pure gold`;
/** One picked piece that was refused, with the server's sentence. */
export interface PickFailure {
  tagNo: string;
  message: string;
}
/**
 * One `requestScrap` per picked piece, one after the other in the order given (EP-27-S9 AC2, AC3).
 * A refused piece is listed with the server's sentence; the requests already created stay created.
 */
export async function requestEach(
  tagNos: readonly string[],
  reason: string,
  run: (input: { tagNo: string; reason: string }) => Promise<{ ok: true; data: { id: string } } | { ok: false; message: string }>,
): Promise<{ firstCreated: string | null; failures: PickFailure[] }> {
  const failures: PickFailure[] = [];
  let firstCreated: string | null = null;
  for (const tagNo of tagNos) {
    const answer = await run({ tagNo, reason });
    if (answer.ok) firstCreated = firstCreated ?? answer.data.id;
    else failures.push({ tagNo, message: answer.message });
  }
  return { firstCreated, failures };
}
