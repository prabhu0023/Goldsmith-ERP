/**
 * Touch and money rules for wholesale estimates, shared by web and api. Everything is integer
 * arithmetic, rounded half-up, and refuses a non-integer.
 *
 *  - Touch is held as basis points of a percent: 91.6 is 9160, 99 is 9900, a 7.4 add-on is 740.
 *    "Touch points" are the text a person types: "7.4".
 *  - Weights are integer units of 0.0001 g (STORED_UNITS_PER_G), as everywhere else.
 *  - Money is integer paise. It crosses the contract as a two-decimal text ("5397.00").
 *  - Fine gold is the figure `fineGold` (never `pureGold`: in this app pureGoldG already means
 *    gross minus stones with no touch applied).
 */
/** Decimals of a gram kept on a fine gold figure; 4 means units of 0.0001 g. One constant, no setting. */
export const FINE_GOLD_DECIMALS = 4;
/** The hallmark charge for a piece with a HUID, in paise (25.00 rupees). Every customer, not a setting. */
export const HALLMARK_CHARGE_PAISE = 2500;
/** The add-on range, in basis points of a percent: -100 to 100 touch points. */
export const ADDON_BP_MIN = -10000;
export const ADDON_BP_MAX = 10000;
/** The largest rate accepted, in paise, so every stone amount stays a safe integer. */
export const RATE_PAISE_MAX = 100_000_000_000;
export const TOUCH_MESSAGES = {
  touchPoints: 'Write the touch add-on in points, like 7.4 or -2.5, with at most two decimals, from -100 to 100.',
  rupees: 'Write the rate in rupees per gram, like 500 or 1250.50, with at most two decimals.',
  duplicateCategory: 'Each category can have only one add-on figure.',
  duplicateStoneType: 'Each stone type can have only one rate.',
  wholeNumber: 'A touch, weight or money figure must be a whole number of its smallest unit.',
} as const;
export type TouchParse = { ok: true; bp: number } | { ok: false; error: string };
export type RupeesParse = { ok: true; paise: number } | { ok: false; error: string };
function assertInteger(...values: number[]): void {
  for (const value of values) if (!Number.isSafeInteger(value)) throw new Error(TOUCH_MESSAGES.wholeNumber);
}
/** Half-up division of a product by 10000 (negative values round toward positive infinity at .5). */
function roundedTenThousandth(a: number, b: number): number {
  assertInteger(a, b);
  const product = a * b;
  if (!Number.isSafeInteger(product + 5000)) throw new Error(TOUCH_MESSAGES.wholeNumber);
  return Math.floor((product + 5000) / 10000);
}
/** "7.4" to 740, "-2.5" to -250, "99" to 9900. Up to two decimals; from -100 to 100. */
export function parseTouchPoints(text: string): TouchParse {
  const match = /^([+-])?(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return { ok: false, error: TOUCH_MESSAGES.touchPoints };
  const magnitude = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  const bp = match[1] === '-' ? -magnitude : magnitude;
  if (bp < ADDON_BP_MIN || bp > ADDON_BP_MAX) return { ok: false, error: TOUCH_MESSAGES.touchPoints };
  return { ok: true, bp: bp === 0 ? 0 : bp };
}
/** 9900 to "99", 8240 to "82.4", 9160 to "91.6", 905 to "9.05", -250 to "-2.5". */
export function touchText(bp: number): string {
  assertInteger(bp);
  const sign = bp < 0 ? '-' : '';
  const magnitude = Math.abs(bp);
  const whole = Math.floor(magnitude / 100);
  const fraction = String(magnitude % 100).padStart(2, '0').replace(/0+$/, '');
  return `${sign}${whole}${fraction === '' ? '' : `.${fraction}`}`;
}
/** "500" to 50000, "1250.5" to 125050. Up to two decimals, no sign. */
export function parseRupees(text: string): RupeesParse {
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return { ok: false, error: TOUCH_MESSAGES.rupees };
  const paise = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (paise > RATE_PAISE_MAX) return { ok: false, error: TOUCH_MESSAGES.rupees };
  return { ok: true, paise };
}
/** 539700 to "5397.00", 50000 to "500.00", 5 to "0.05". */
export function rupeesText(paise: number): string {
  assertInteger(paise);
  const sign = paise < 0 ? '-' : '';
  const magnitude = Math.abs(paise);
  return `${sign}${Math.floor(magnitude / 100)}.${String(magnitude % 100).padStart(2, '0')}`;
}
/** The touch of a purity as basis points of a percent: fineness 916 (parts per thousand) is 9160. */
export function touchBpOfFineness(fineness: number): number {
  assertInteger(fineness);
  return fineness * 10;
}
/** A piece's touch plus the customer's add-on for its category: 9160 + 740 is 9900. */
export function chargedTouchBp(pieceBp: number, addOnBp: number): number {
  assertInteger(pieceBp, addOnBp);
  return pieceBp + addOnBp;
}
/** Fine gold in units of 0.0001 g: net units times the charged touch, half-up. 708200 at 9900 is 701118. */
export function fineGoldUnits(netUnits: number, chargedBp: number): number {
  return roundedTenThousandth(netUnits, chargedBp);
}
/** Paise for a stone weight in units of 0.0001 g at a rate in paise per gram, half-up. */
export function stoneAmountPaise(weightUnits: number, ratePaise: number): number {
  return roundedTenThousandth(weightUnits, ratePaise);
}
