/**
 * A Code 128 encoder for the tag barcode, no dependency. Subset B covers ASCII 32 to 126, which holds
 * the letters and digits of a tag number such as TAG-9101. Subset C packs two digits into each symbol,
 * so a digits-only code is about half as wide (05260001 is 79 modules in C, 123 in B). Subset C is
 * only for digits; a code with an odd number of digits starts in B for its first digit.
 */
const START_B = 104;
const START_C = 105;
const CODE_C = 99;
const STOP = 106;

/** Bar and space widths, in modules, for symbol values 0 to 106. The stop (106) has seven widths. */
export const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

function checkText(text: string): void {
  if (text.length === 0) throw new RangeError('A barcode needs some text.');
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (ch.length !== 1 || code < 32 || code > 126) {
      throw new RangeError(`"${ch}" cannot be written in a Code 128 barcode (ASCII 32 to 126 only).`);
    }
  }
}

/** The check value: (start value + sum of position * value) mod 103, positions counted from 1. */
export function code128Checksum(text: string): number {
  checkText(text);
  let sum = START_B;
  for (let i = 0; i < text.length; i += 1) sum += (i + 1) * (text.charCodeAt(i) - 32);
  return sum % 103;
}

/** Start B, one value per character, the check value and the stop. */
export function code128Values(text: string): number[] {
  checkText(text);
  return [START_B, ...Array.from(text, (ch) => ch.charCodeAt(0) - 32), code128Checksum(text), STOP];
}

/** The black bars in whole module units for a list of symbol values, from x = 0, with no quiet zone. */
function barsOfValues(values: readonly number[]): { bars: { x: number; width: number }[]; modules: number } {
  const bars: { x: number; width: number }[] = [];
  let x = 0;
  for (const value of values) {
    const widths = CODE128_PATTERNS[value];
    for (let i = 0; i < widths.length; i += 1) {
      const width = Number(widths[i]);
      if (i % 2 === 0) bars.push({ x, width });
      x += width;
    }
  }
  return { bars, modules: x };
}

/** The black bars in whole module units, from x = 0, with no quiet zone. */
export function code128Bars(text: string): { bars: { x: number; width: number }[]; modules: number } {
  return barsOfValues(code128Values(text));
}

function checkDigits(digits: string): void {
  if (!/^[0-9]+$/.test(digits)) throw new RangeError('A subset C barcode is digits only (0 to 9), and needs at least one.');
}

/**
 * Subset C symbol values: start, the check value, the stop. An even digit count is Start C and one
 * symbol per pair. An odd count is Start B, the first digit, Code C, then the pairs (a lone digit
 * stays in B). Pairs are symbol values 00 to 99.
 */
export function code128CValues(digits: string): number[] {
  checkDigits(digits);
  const odd = digits.length % 2 === 1;
  const body: number[] = [];
  if (odd) body.push(digits.charCodeAt(0) - 32);
  if (odd && digits.length > 1) body.push(CODE_C);
  for (let i = odd ? 1 : 0; i < digits.length; i += 2) body.push(Number(digits.slice(i, i + 2)));
  const start = odd ? START_B : START_C;
  const sum = body.reduce((total, value, i) => total + (i + 1) * value, start);
  return [start, ...body, sum % 103, STOP];
}

/** The bars of a digits-only code in subset C, from x = 0, with no quiet zone. */
export function code128CBars(digits: string): { bars: { x: number; width: number }[]; modules: number } {
  return barsOfValues(code128CValues(digits));
}
