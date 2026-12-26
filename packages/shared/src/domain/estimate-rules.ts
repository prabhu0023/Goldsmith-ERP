/**
 * Touch-based wholesale estimates: the statuses, the code prefixes, the sentences, one estimate line
 * built from a piece's facts and the customer's terms, and the totals of a sheet. Pure, no I/O: the
 * api is the authority and the web uses the same rules for instant feedback.
 *
 * Every figure is an integer. Weights are units of 0.0001 g, touch is basis points of a percent and
 * money is paise (see touch-rules.ts). The sheet total of fine gold is the sum of the rounded line
 * figures, never a recomputation from the total net weight. The figure is called `fineGold`, never
 * `pureGold`: in this app pureGoldG already means gross minus stones with no touch applied.
 */
import {
  chargedTouchBp,
  fineGoldUnits,
  HALLMARK_CHARGE_PAISE,
  stoneAmountPaise,
  touchBpOfFineness,
} from './touch-rules.js';

export const ESTIMATE_STATUSES = ['pending', 'approved', 'sold'] as const;
export type EstimateStatus = (typeof ESTIMATE_STATUSES)[number];
export const ESTIMATE_STATUS_WORDS: Record<EstimateStatus, string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  sold: 'Sold',
};
/** Where a line's add-on came from: the customer's figure for the category, or none (add-on 0). */
export const ADD_ON_SOURCES = ['customer', 'none'] as const;
export type AddOnSource = (typeof ADD_ON_SOURCES)[number];

/** The estimate code prefix for a shop date "2026-12-25": "EST-2026" (the code is `EST-2026-001`). */
export function estimateCodePrefix(shopDate: string): string {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(shopDate);
  if (!m) throw new Error(`Not a date (YYYY-MM-DD): ${JSON.stringify(shopDate)}`);
  return `EST-${m[1]}`;
}

/** The approval record's code prefix for a shop date: "EA-2026" (the code is `EA-2026-001`). */
export function estimateApprovalCodePrefix(shopDate: string): string {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(shopDate);
  if (!m) throw new Error(`Not a date (YYYY-MM-DD): ${JSON.stringify(shopDate)}`);
  return `EA-${m[1]}`;
}

/** "Ruby", "Ruby and Emerald", "Ruby, Emerald and Polki". */
function listOf(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export const ESTIMATE_MESSAGES = {
  noPieces: 'Add the pieces for the estimate.',
  pickCustomer: 'Pick the customer this estimate is for.',
  notInStock: (tag: string) => `${tag} is not in stock.`,
  noPurity: (tag: string) => `${tag} has no purity set, so its touch is unknown.`,
  missingRates: (customer: string, types: readonly string[]) =>
    `Set ${customer}'s rate for ${listOf(types)} on the customer record before making this estimate.`,
  ownEstimate: 'You made this estimate, so someone else has to approve it.',
  alreadyApproved: (code: string) => `${code} is already approved.`,
  notApproved: (code: string) => `${code} is not approved yet.`,
  alreadySold: (code: string) => `${code} is already sold.`,
  mustSellAll: (code: string) => `The sale must list exactly the pieces of ${code}.`,
  estimateAndLead: 'An estimate sale cannot also be for a lead.',
  estimateAndMemo: 'An estimate sale cannot also be for a memo.',
  wrongCustomer: 'This sale goes to the customer on the estimate.',
} as const;

/** One stone row of a piece: its stone type (key and name) and its weight in units of 0.0001 g. */
export interface EstimateStoneFact {
  /** The stone type's code ("INC-001"), the key of the customer's rates. */
  typeKey: string;
  type: string;
  weightUnits: number;
}

export interface EstimatePieceFacts {
  grossUnits: number;
  /** Stone units as stored on the piece (they already include wax). */
  stoneUnits: number;
  /** Parts per thousand of the piece's purity: 22K is 916. */
  fineness: number;
  hasHuid: boolean;
  stones: readonly EstimateStoneFact[];
}

export interface EstimateTerms {
  /** The customer's add-on for the piece's category in basis points; null when none is set or the piece has no category. */
  addOnBp: number | null;
  /** The customer's rate per stone type code, in paise per gram. A rate of 0 is present. */
  stoneRates: ReadonlyMap<string, number>;
}

export interface EstimateStoneLine {
  type: string;
  weightUnits: number;
  ratePaise: number;
  amountPaise: number;
}

export interface EstimateLineFigures {
  grossUnits: number;
  stoneUnits: number;
  netUnits: number;
  touchBp: number;
  addOnBp: number;
  addOnSource: AddOnSource;
  chargedBp: number;
  fineUnits: number;
  stones: EstimateStoneLine[];
  stoneAmountPaise: number;
  hallmarkPaise: number;
}

/** A stone row counts as used when its weight is above 0. */
function used(stones: readonly EstimateStoneFact[]): EstimateStoneFact[] {
  return stones.filter((s) => s.weightUnits > 0);
}

/** The names of the used stone types the customer has no rate for, each once, in the order met. */
export function missingStoneRates(stones: readonly EstimateStoneFact[], rates: ReadonlyMap<string, number>): string[] {
  const names: string[] = [];
  for (const stone of used(stones)) if (!rates.has(stone.typeKey) && !names.includes(stone.type)) names.push(stone.type);
  return names;
}

/** Every figure of one estimate line. Throws when a used stone type has no rate: the api refuses before it gets here. */
export function buildEstimateLine(piece: EstimatePieceFacts, terms: EstimateTerms): EstimateLineFigures {
  const netUnits = piece.grossUnits - piece.stoneUnits;
  const touchBp = touchBpOfFineness(piece.fineness);
  const addOnBp = terms.addOnBp ?? 0;
  const addOnSource: AddOnSource = terms.addOnBp === null ? 'none' : 'customer';
  const chargedBp = chargedTouchBp(touchBp, addOnBp);
  const stones = used(piece.stones).map((s) => {
    const ratePaise = terms.stoneRates.get(s.typeKey);
    if (ratePaise === undefined) throw new Error(`No rate for ${s.type}`);
    return { type: s.type, weightUnits: s.weightUnits, ratePaise, amountPaise: stoneAmountPaise(s.weightUnits, ratePaise) };
  });
  return {
    grossUnits: piece.grossUnits,
    stoneUnits: piece.stoneUnits,
    netUnits,
    touchBp,
    addOnBp,
    addOnSource,
    chargedBp,
    fineUnits: fineGoldUnits(netUnits, chargedBp),
    stones,
    stoneAmountPaise: stones.reduce((sum, s) => sum + s.amountPaise, 0),
    hallmarkPaise: piece.hasHuid ? HALLMARK_CHARGE_PAISE : 0,
  };
}

export interface EstimateLineSums {
  grossUnits: number;
  stoneUnits: number;
  netUnits: number;
  fineUnits: number;
  stoneAmountPaise: number;
  hallmarkPaise: number;
}

export interface EstimateTotalsFigures {
  count: number;
  grossUnits: number;
  stoneUnits: number;
  netUnits: number;
  fineUnits: number;
  stoneAmountPaise: number;
  /** Pieces that carry the hallmark charge. */
  hallmarkPieces: number;
  hallmarkPaise: number;
}

/** The sheet totals: integer sums of the rounded line figures. */
export function estimateTotals(lines: readonly EstimateLineSums[]): EstimateTotalsFigures {
  const sum = (pick: (l: EstimateLineSums) => number) => lines.reduce((total, l) => total + pick(l), 0);
  return {
    count: lines.length,
    grossUnits: sum((l) => l.grossUnits),
    stoneUnits: sum((l) => l.stoneUnits),
    netUnits: sum((l) => l.netUnits),
    fineUnits: sum((l) => l.fineUnits),
    stoneAmountPaise: sum((l) => l.stoneAmountPaise),
    hallmarkPieces: lines.filter((l) => l.hallmarkPaise > 0).length,
    hallmarkPaise: sum((l) => l.hallmarkPaise),
  };
}
