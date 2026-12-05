import type { LeadState, PieceStatus } from '../types/jewellery.js';
import { DomainError } from './domain-error.js';
import { assertCanConvert } from './leads.js';
/** The sentences the lead routing operations refuse or answer with (EP-30). */
export const LEAD_ROUTE_MESSAGES = {
  alreadyRouted: 'That line has already been routed.',
  /** A make send names a lead without a line, or a line without a lead (proposed wording, FU-EP30-02). */
  sayWhichLine: 'Say which line of the lead this is.',
  closed: 'This lead is closed.',
  /** "TAG-8841 is not in stock." */
  notInStock: (tagNo: string): string => `${tagNo} is not in stock.`,
  /** "A link covers one piece. This line asks for 2, so make it." */
  oneLink: (qty: number): string => `A link covers one piece. This line asks for ${qty}, so make it.`,
  notLinked: 'That line is not linked to stock.',
  onlyLinkedCanUnlink: 'Only a line linked to stock can be unlinked.',
  /** "Not reserved. Anyone can still sell TAG-8841." */
  notReserved: (tagNo: string): string => `Not reserved. Anyone can still sell ${tagNo}.`,
  goneSold: (tagNo: string): string => `${tagNo} has been sold. Pick another piece or make it.`,
  goneScrapped: (tagNo: string): string => `${tagNo} has been scrapped. Pick another piece or make it.`,
  stopped: (tagNo: string): string => `${tagNo} is stopped and cannot be sold right now.`,
} as const;
/** A lead takes a route (a link or a make job) unless it still needs a glance or is lost (EP-30-S2, S4, S5). */
export function assertCanRoute(state: LeadState): void {
  assertCanConvert(state);
  if (state === 'lost') throw new DomainError(LEAD_ROUTE_MESSAGES.closed);
}
/**
 * The lead state after a route change (EP-30-S2): `converted` when it has lines and every line has a
 * route, `being_worked` once a line is routed (or when a converted lead loses a route), else the state
 * it had. A `lost` or `needs_glance` lead is never changed. A line counts as routed whatever became of its piece.
 */
export function settledLeadState(state: LeadState, routedCount: number, lineCount: number): LeadState {
  if (state === 'lost' || state === 'needs_glance') return state;
  if (lineCount > 0 && routedCount >= lineCount) return 'converted';
  if (routedCount > 0 || state === 'converted') return 'being_worked';
  return state;
}
const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);
/**
 * Whether a piece of this kind looks like what the line names: one contains the other (any case), or
 * every word of three letters or more in the line name is in the kind. A piece with no kind matches nothing.
 */
export function lineKindMatches(lineName: string, pieceKind: string | null): boolean {
  const kind = (pieceKind ?? '').trim().toLowerCase();
  if (kind === '') return false;
  const want = lineName.trim().toLowerCase();
  if (want === '') return false;
  if (kind.includes(want) || want.includes(kind)) return true;
  const wanted = words(lineName);
  return wanted.length > 0 && wanted.every((w) => kind.includes(w));
}
/** One weight in units of 0.0001 g is within 20% of the line's approximate weight; no weight on the line matches all. */
export function withinWeightWindow(approxUnits: number | null, units: number): boolean {
  if (approxUnits === null) return true;
  return 5 * Math.abs(units - approxUnits) <= approxUnits;
}
/** How far a piece is from the line's weight: the nearer of its gross and pure gold weights, in units. 0 with no weight. */
export function lineMatchCloseness(approxUnits: number | null, grossUnits: number, pureGoldUnits: number): number {
  if (approxUnits === null) return 0;
  return Math.min(Math.abs(grossUnits - approxUnits), Math.abs(pureGoldUnits - approxUnits));
}
/** Whether a linked piece has left stock for good (EP-30-S8): sold or scrapped. A stopped piece is not gone. */
export function pieceGone(status: PieceStatus): 'sold' | 'scrapped' | null {
  if (status === 'billed') return 'sold';
  if (status === 'scrapped') return 'scrapped';
  return null;
}
