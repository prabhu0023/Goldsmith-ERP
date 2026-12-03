import type { OperationResult } from '@goldsmith/shared';
import type { RouteId } from '../../nav';
import { defineQuery } from '../../query/query-client';
export type TodayCard = OperationResult<'readTodayCards'>['cards'][number];
export type ShowcaseFigures = OperationResult<'readShowcaseFigures'>;
export type WishDue = OperationResult<'listWishesDueToday'>['items'][number];
export type FoundPiece = NonNullable<OperationResult<'findPieceByTerm'>['piece']>;
/** The cards of "Needs you now", ranked by the server (EP-31-S1, S2); the browser never sorts them. */
export const cardsQuery = defineQuery({ op: 'readTodayCards', input: {} });
/** The showcase figures in grams and counts (EP-31-S8). */
export const figuresQuery = defineQuery({ op: 'readShowcaseFigures', input: {} });
/** Birthdays and anniversaries not yet wished today (EP-31-S9). */
export const wishesDueQuery = defineQuery({ op: 'listWishesDueToday', input: {} });
/** The live stream allows 50 channels (EP-07); Today follows at most that many parcels (FU-EP31-03). */
export const PARCEL_FOLLOW_LIMIT = 50;
/**
 * The parcels whose channel Today follows: one per parcel card, in card order, at most 50.
 * `parcel.stopped` and `tag.saved` reach staff only on `parcel:<code>` (EP-31-S11 AC3, AC4).
 */
export function parcelsToFollow(cards: readonly TodayCard[]): string[] {
  const codes = new Set<string>();
  for (const card of cards) {
    const code = card.kind.startsWith('parcel_') ? card.action?.params.parcelId : undefined;
    if (code) codes.add(code);
    if (codes.size >= PARCEL_FOLLOW_LIMIT) break;
  }
  return [...codes];
}
export const MISS_LINE = 'Nothing in the book matches that.';
/** What "Find it" does with the box and the server's answer (EP-31-S10 AC1 to AC5). */
export type SearchStep = { kind: 'browse' } | { kind: 'ask'; term: string };
export type SearchOutcome = { kind: 'browse' } | { kind: 'open'; pieceId: string } | { kind: 'miss' };
/** An empty box opens the stock list with no piece; any other text is asked of the server, trimmed. */
export const searchStep = (box: string): SearchStep => {
  const term = box.trim();
  return term ? { kind: 'ask', term } : { kind: 'browse' };
};
/** A hit opens its tag on `stock`; no hit shows the miss line. */
export const searchOutcome = (piece: Pick<FoundPiece, 'tagNo'> | null): SearchOutcome =>
  piece ? { kind: 'open', pieceId: piece.tagNo } : { kind: 'miss' };
/** The three start tiles of S7: where each opens and the hint under it (no quote, no price). */
export const START_TILES: readonly { title: string; hint: string; route: RouteId }[] = [
  { title: 'Sell a piece', hint: 'Scan tags, record the bill.', route: 'stock-out' },
  { title: 'Receive a parcel', hint: 'Weigh it before tagging.', route: 'parcel-arrival' },
  { title: 'Add a customer', hint: 'Name, phone and wishes.', route: 'customer-new' },
];
