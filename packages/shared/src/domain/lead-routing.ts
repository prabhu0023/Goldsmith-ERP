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
  /** Several pieces may be linked to one line, up to its quantity. */
  oneLinkLimit: (qty: number): string => `This line asks for ${qty}. ${qty} pieces are already linked.`,
  /** A lead is sold from stock or made, not both. `kind` is what the lead already is. */
  otherKind: (kind: 'stock' | 'make'): string =>
    kind === 'stock'
      ? 'This lead is already being sold from stock. Start a new lead to make it.'
      : 'This lead is already being made. Start a new lead to sell it from stock.',
  soldCannotUnlink: (tagNo: string): string => `${tagNo} has been sold, so it cannot be unlinked.`,
  needCustomer: 'Pick the customer for this sale.',
  /** The same piece twice in one lead, on the same line or another. */
  alreadyLinkedToLead: (tagNo: string): string => `${tagNo} is already linked to this lead.`,
  /** A tag linked to this lead was sold through a stock-out that is not this lead's. Names no other lead or customer. */
  soldElsewhere: (tagNo: string): string => `${tagNo} was sold on another lead. Unlink it and link a new tag.`,
  severalPieces: 'This line has several pieces. Say which one to unlink.',
  notLinkedToLead: (tagNo: string): string => `${tagNo} is not linked to this lead.`,
  hasSale: 'A lead with a sale cannot be marked lost.',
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
/**
 * The state of a stock lead (sold from stock, EP-30), settled after a link, an unlink or a sale: `converted`
 * when it has lines and every line has sold at least its quantity (`soldLines` counts those lines), else
 * `being_worked`. A `lost` or `needs_glance` lead is never changed. Linking alone does not convert it.
 */
export function settledStockLeadState(state: LeadState, soldLines: number, lineCount: number): LeadState {
  if (state === 'lost' || state === 'needs_glance') return state;
  if (lineCount > 0 && soldLines >= lineCount) return 'converted';
  return 'being_worked';
}
/** Whether a lead is a stock lead: it has a stock line and no make line. Legacy leads that mix both keep the old rules. */
export function isStockLead(routes: readonly ('stock' | 'make' | null)[]): boolean {
  return routes.includes('stock') && !routes.includes('make');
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
