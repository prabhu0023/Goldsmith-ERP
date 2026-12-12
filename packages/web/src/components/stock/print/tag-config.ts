import { tagDigitsOnly } from '@goldsmith/shared';
/**
 * The one place the printed tag's size and layout live.
 *
 * The tag is a two-panel die-cut label: a top panel (barcode, gross and net weight, item code and
 * logo) stacked directly on a bottom panel (stone weights by type). The line between them is a
 * fold, so the neck is 0. A thin tail strip runs off the left edge of the bottom panel; it is the
 * tie that attaches the tag to the piece.
 *
 * MEASURED-FROM-PHOTO: every number marked so below was read off a photo of the owner's real tag
 * against a ruler, accurate to about +-1 mm. Confirm each on a real printed sticker with a caliper
 * or ruler, then edit this file and nothing else. A number marked WORKING VALUE was not measured.
 *
 * Every length is in millimetres, including the font sizes. Everything on a panel is placed
 * absolutely from the panel's top left corner, so text never wraps or pushes its neighbours.
 *
 * gapMm: 0 for pre-cut or gap-sensed labels, where the driver paper size equals the label. For a
 * continuous roll, set it to the spacing wanted between tags: the page height becomes
 * labelHeightMm + gapMm and the label is drawn at the top of the page.
 */
export interface PanelConfig {
  widthMm: number;
  heightMm: number;
}
export interface BoxMm {
  leftMm: number;
  topMm: number;
  widthMm: number;
  heightMm: number;
}
/** One stone-weight cell: the abbreviation printed, the stone type it sums, and where it prints. */
export interface StoneField {
  abbr: string;
  /** The stone type NAME as it is in the shop's reference data (matched ignoring case and spacing). */
  stoneType: string;
  /** left and right always print (zero shows the zero text); extra prints only when the weight is not zero. */
  column: 'left' | 'right' | 'extra';
}
/** The tail strip that runs off the bottom panel. It lies outside both panels. */
export interface TailConfig {
  /** false: the label has no tail and the page does not reserve space for one. */
  enabled: boolean;
  /**
   * true: the tail is drawn as an outline, as part of the sticker. false: the space is reserved and
   * left blank. Either way the page is wide enough for the tail whenever `enabled` is true.
   */
  printed: boolean;
  /** Which edge of the bottom panel the tail leaves. */
  side: 'left' | 'right';
  /** How far the tail runs out from the panel edge. */
  lengthMm: number;
  /** The thickness of the strip (its width across). */
  widthMm: number;
  /** The distance from the bottom edge of the bottom panel to the middle of the strip. */
  centreFromBottomMm: number;
}
/** What the barcode encodes: the characters, and the Code 128 subset that writes them. */
export interface BarcodeContent {
  value: string;
  subset: 'B' | 'C';
}
export interface TagConfig {
  topPanel: PanelConfig;
  bottomPanel: PanelConfig;
  /** The unprinted gap between the two panels. 0 when they are stacked directly and the line is a fold. */
  neckMm: number;
  tail: TailConfig;
  /** The spacing between labels on a continuous roll; 0 for pre-cut labels. */
  gapMm: number;
  /**
   * How the label is turned on the page the printer is given. 0: the page is the label as drawn
   * (30 wide x 40 tall). 90 or 270: the page is the label turned a quarter turn (40 wide x 30 tall) and
   * the label is drawn turned onto it, clockwise for 90 and anticlockwise for 270. Use 90 or 270 when
   * the printer feeds the label sideways, so the tag comes out reading left to right instead of top to
   * bottom. If it comes out upside down, switch between 90 and 270.
   */
  rotation: 0 | 90 | 270;
  /**
   * The paper the driver is set to, and where the whole tag sits on it. The tag keeps its size; only
   * its place on the page changes.
   * - widthMm 'driver': the app does not set a page size. The page is whatever paper the printer driver
   *   is set to (for a 2-up roll, both labels side by side), and the tag sits against the `align` edge,
   *   `edgeMm` in from it. The tag lands on the right-hand label without the app knowing the roll width.
   * - widthMm a number: the page is that wide (never narrower than the tag), the tag against `align`.
   * - widthMm null: the page is exactly the tag.
   */
  paper: { widthMm: number | null | 'driver'; align: 'left' | 'right'; edgeMm: number };
  fontMm: { weights: number; code: number; stones: number };
  /** The CSS font weight of the bottom panel's stone cells: 400 regular, 700 bold. */
  stonesFontWeight: 400 | 700;
  /** The abbreviations printed before the top panel's gross and net weights. */
  weightLabels: { gross: string; net: string };
  /** What goes between an abbreviation and its weight. The owner's tag prints 'GW:.000', with no space. */
  separator: string;
  /** The top panel's three text rows (gross, net, item code), placed from the panel's left and top. */
  topText: { leftMm: number; firstRowTopMm: number; rowPitchMm: number };
  /**
   * The bottom panel's two columns. The left column starts `leftMm` from the panel's left edge, the
   * right column at `rightColumnPct` of the panel width. Rows start `firstRowTopMm` from the panel's top.
   */
  stones: { leftMm: number; rightColumnPct: number; firstRowTopMm: number; rowPitchMm: number };
  /** Decimals printed on every weight. The stored four are rounded half up to this. */
  weightDecimals: number;
  /** What a zero weight prints. The owner's old tag prints '.000'; set '0.000' to change. */
  zeroText: string;
  /**
   * The barcode box on the top panel. Its width includes the quiet zones: the bars and the
   * `quietModules` empty modules on each side all lie inside it. It is exactly 2 dots per module
   * at the printer's DPI, never narrower.
   */
  barcode: BoxMm & {
    /** Printer resolution in dots per inch. 203 is confirmed by the owner: 1 dot is 0.125 mm. */
    dpi: number;
    /** Printer dots in the narrowest bar. */
    moduleDots: number;
    /** Empty modules kept clear on each side of the bars. */
    quietModules: number;
  };
  /** The code printed as text on the item-code row. It is the full tag number, TAG-MMYY-NNNN. */
  itemCodeOf: (d: { tagNo: string }) => string;
  /**
   * What the barcode encodes. A TAG-MMYY-NNNN tag encodes its digits only (MMYYNNNN) in Code 128
   * subset C, which is about half as wide as the full text. Any other tag (older TAG-NNNN, hand-typed)
   * has no digits-only form: it encodes the full tag in subset B, which is wider than the barcode box
   * and is cut off there (the print still goes ahead). The scan side maps the digits back to the tag
   * (`scannedTagNumber` in @goldsmith/shared).
   */
  barcodeOf: (d: { tagNo: string }) => BarcodeContent;
  logo: {
    /** A URL under packages/web/public/ (never an import), or null to print the text. */
    imagePath: string | null;
    text: string;
    widthMm: number;
    heightMm: number;
    fontMm: number;
    /** The distance from the bottom panel's right edge to the logo. */
    rightMm: number;
    /** The distance from the bottom panel's bottom edge to the logo. */
    bottomMm: number;
  };
  stoneFields: readonly StoneField[];
}
/** The narrowest bar the app allows, in printer dots. Below it jewellery tags stop scanning once scuffed. */
export const MIN_MODULE_DOTS = 2;
/**
 * The longest weight text each fit test assumes. A weight longer than this can be clipped by its
 * panel, so it is a limit of the label, not just of the test. Gross and net are 100000.000. A stone
 * cell is 999.999: the right column (13.2 mm) holds "WS/AD: 999.999" at the stone font, with 0.2 mm to spare.
 */
export const WORST_CASE_TEXT = { weight: '100000.000', stone: '999.999' } as const;
export const TAG_CONFIG: TagConfig = {
  // The label is 30 mm wide and 40 mm tall (the owner's stated size). MARGINS HALVED (the owner's choice),
  // from the old-tag layout: the space above the barcode 2.3 -> 1.15 mm, and the space between the tag
  // number and the stone weights 4.65 -> 2.3 mm. The top panel ends 1.15 mm under the tag number row and
  // the bottom panel takes the rest of the 40 mm.
  topPanel: { widthMm: 30, heightMm: 16.6 },
  bottomPanel: { widthMm: 30, heightMm: 23.4 },
  neckMm: 0, // measured from photo: no neck, the line between the panels is a fold
  tail: {
    enabled: false, // the tail lies outside the 30 x 40 mm label, so the page does not reserve width for it
    printed: false,
    side: 'left', // measured from photo
    lengthMm: 27, // measured from photo
    widthMm: 2, // measured from photo
    centreFromBottomMm: 10, // vertically centred on the 20 mm bottom panel (photo: about 10.5 mm)
  },
  gapMm: 0,
  // Upright: the page is the tag as drawn, 30 wide x 40 tall, like the owner's tag photo. 90 or 270
  // turn the tag a quarter turn onto a 40 x 30 page, for a printer that feeds it sideways.
  rotation: 0,
  // The owner's roll is 2-up (a left and a right label side by side) and the tag must print only on the
  // right one. The page is the driver's paper (the whole roll width) and the tag sits against its right
  // edge. edgeMm: the liner showing right of the right label: NOT MEASURED, 0 until it is.
  paper: { widthMm: 'driver', align: 'right', edgeMm: 0 },
  // Everything below is MEASURED-FROM-PHOTO of the owner's printed tag (A831712) against the ruler, about
  // 7.5 px per mm, +-0.5 mm: confirm on a real print.
  // Type: 2 px (0.53 mm) larger than the old tag's, the owner's choice: GW/NW 3.13 mm em (about 8.9 pt,
  // was 2.6), code 2.73 mm (was 2.2). code stays smaller than GW/NW because TAG-0526-0001 (13 characters)
  // is nearly twice as long as A831712. stones stay 2.1 mm: at 2.63 mm, "WS/AD:999.999" (18.9 mm) and
  // "SW:999.999" (14.5 mm) no longer fit their columns (15.9 and 13.1 mm wide).
  fontMm: { weights: 3.13, code: 2.73, stones: 2.1 },
  // Bold: the owner saw the stone cells print faint next to the larger GW/NW. Bold Arial still fits:
  // "WS/AD:999.999" is 15.3 mm in the 15.9 mm right column.
  stonesFontWeight: 700,
  weightLabels: { gross: 'GW', net: 'NW' },
  separator: ':',
  // Three rows (GW, NW, item code) 3.6 mm apart as on the old tag, 1 mm from the left edge, 0.5 mm under the
  // barcode as before: 4.65 + 3 x 3.6 = 15.45 mm, 1.15 mm inside the 16.6 mm top panel.
  topText: { leftMm: 1, firstRowTopMm: 4.65, rowPitchMm: 3.6 },
  // Stone rows 3.1 mm apart as on the old tag, 1 mm from the left edge, the right column (RW, WS/AD, CW)
  // at 47% of the width, starting 1.15 mm into the bottom panel (2.3 mm under the tag number in all). EW,
  // the fifth row, ends 1.15 + 5 x 3.1 = 16.65 mm into the bottom panel, 33.25 mm from the tag's top; the
  // extras row ends at 19.75 mm.
  stones: { leftMm: 1, rightColumnPct: 47, firstRowTopMm: 1.15, rowPitchMm: 3.1 },
  weightDecimals: 3,
  zeroText: '.000',
  // Barcode box, 3 mm tall, 1.15 mm from the top (half the old tag's 2.3 mm). The box starts at the panel's left edge, so its
  // 2.5 mm quiet zone puts the bars 2.5 mm in, as on the old tag.
  // The measured bars were about 18 mm wide, but an 8-digit Code 128 C code is 79 modules: 19.8 mm of bars
  // plus 2 x 2.5 mm of quiet zone is 24.8 mm at 0.25 mm per module. The box is therefore widened to 25 mm
  // (WORKING VALUE) and ends 25 mm from the panel's left edge, inside the 30 mm panel.
  // DPI 203 is confirmed by the owner; a 2-dot module is 0.25 mm.
  barcode: { leftMm: 0, topMm: 1.15, widthMm: 25, heightMm: 3, dpi: 203, moduleDots: MIN_MODULE_DOTS, quietModules: 10 },
  itemCodeOf: (d) => d.tagNo,
  barcodeOf: (d) => {
    const digits = tagDigitsOnly(d.tagNo);
    return digits === null ? { value: d.tagNo, subset: 'B' } : { value: digits, subset: 'C' };
  },
  // The JD logo is PRE-PRINTED on the label stock: the app prints nothing there (imagePath null). With
  // the stone weights moved up it no longer fits beside the item code, so its space is kept at the bottom
  // right of the tag, under the stone weights, about 4.5 x 6 mm. It is clear of every fixed row and of the
  // first three extras; the fourth extra (Un wt), when not zero, prints into it. WORKING VALUE: check where
  // it sits on the real stock.
  logo: { imagePath: null, text: 'JD', widthMm: 4.5, heightMm: 6, fontMm: 3, rightMm: 1.5, bottomMm: 0.5 },
  // KW is KUNDAN weight (the owner confirmed). Un wt is the uncut weight, a Kundan-only cell that
  // prints only when it is not zero. The other abbreviations are the owner's old-tag list: S.Wt,
  // P.Wt, B.Wt, E.Wt, R.Wt, W.S/A.D, C.Wt, L.S.Wt, L.B.Wt, special stones.
  stoneFields: [
    { abbr: 'SW', stoneType: 'Stones', column: 'left' }, // S.Wt
    { abbr: 'KW', stoneType: 'Kundan weight', column: 'left' }, // K.Wt
    { abbr: 'PW', stoneType: 'Pearls', column: 'left' }, // P.Wt
    { abbr: 'BW', stoneType: 'Beads', column: 'left' }, // B.Wt
    { abbr: 'EW', stoneType: 'Real emerald', column: 'left' }, // E.Wt
    { abbr: 'RW', stoneType: 'Real ruby', column: 'right' }, // R.Wt
    { abbr: 'WS/AD', stoneType: 'White stone / AD', column: 'right' }, // W.S/A.D
    { abbr: 'CW', stoneType: 'Coral', column: 'right' }, // C.Wt
    { abbr: 'LS', stoneType: 'Lab stones', column: 'extra' }, // L.S.Wt
    { abbr: 'LSB', stoneType: 'Lab beads', column: 'extra' }, // L.B.Wt
    { abbr: 'SS', stoneType: 'Special green / red', column: 'extra' }, // special stones
    { abbr: 'Un wt', stoneType: 'Uncut', column: 'extra' }, // uncut weight, Kundan only
  ],
};
/** The width of the narrowest bar: a whole number of printer dots, so bars never blur. */
export const moduleMm = (c: TagConfig, moduleDots: number = c.barcode.moduleDots): number => (moduleDots * 25.4) / c.barcode.dpi;
/** The width of the two stacked panels: the wider of them. */
export const panelsWidthMm = (c: TagConfig): number => Math.max(c.topPanel.widthMm, c.bottomPanel.widthMm);
/** The space the tail adds to the label width: its length when there is a tail, else 0. */
export const tailReservedMm = (c: TagConfig): number => (c.tail.enabled ? c.tail.lengthMm : 0);
/** How far the panels start from the label's left edge: the tail's length when it is on the left. */
export const panelsLeftMm = (c: TagConfig): number => (c.tail.side === 'left' ? tailReservedMm(c) : 0);
/** The label width: the panels plus the tail, so the page never clips the tail. */
export const labelWidthMm = (c: TagConfig): number => panelsWidthMm(c) + tailReservedMm(c);
/** The label height: top panel, neck and bottom panel. The tail lies beside the bottom panel and adds none. */
export const labelHeightMm = (c: TagConfig): number => c.topPanel.heightMm + c.neckMm + c.bottomPanel.heightMm;
/** Whether the label is drawn a quarter turn onto its page. */
export const isTurned = (c: TagConfig): boolean => c.rotation !== 0;
/** How wide the label lies on the page: its width, or with a quarter turn its height plus the gap. */
const footprintWidthMm = (c: TagConfig): number => (isTurned(c) ? labelHeightMm(c) + c.gapMm : labelWidthMm(c));
/** The page width the driver is given: the paper width when set and wider than the label, else the label's. */
export const pageWidthMm = (c: TagConfig): number => Math.max(footprintWidthMm(c), typeof c.paper.widthMm === 'number' ? c.paper.widthMm : 0);
/** Whether the page is the printer driver's paper, with no size set by the app. */
export const usesDriverPaper = (c: TagConfig): boolean => c.paper.widthMm === 'driver';
/** How far the tag starts from the page's left edge: 0 against the left, the spare width against the right. */
export const labelOffsetMm = (c: TagConfig): number =>
  c.paper.align === 'right' ? pageWidthMm(c) - footprintWidthMm(c) - c.paper.edgeMm : c.paper.edgeMm;
/** The page height the driver is given: the label plus the gap below it, or with a quarter turn the label width. */
export const pageHeightMm = (c: TagConfig): number => (isTurned(c) ? labelWidthMm(c) : labelHeightMm(c) + c.gapMm);
/**
 * The CSS transform that puts the label, drawn upright from the page's top left corner, onto the page.
 * Turned about the top left corner, then moved back into the page. No scale: millimetres stay millimetres.
 */
export function labelTransform(c: TagConfig): string | null {
  if (c.rotation === 90) return `translateX(${labelHeightMm(c)}mm) rotate(90deg)`;
  if (c.rotation === 270) return `translateY(${labelWidthMm(c)}mm) rotate(-90deg)`;
  return null;
}
/** The top of the bottom panel, from the top of the label. */
export const bottomPanelTopMm = (c: TagConfig): number => c.topPanel.heightMm + c.neckMm;
/** The top of the tail strip, from the top of the label. */
export const tailTopMm = (c: TagConfig): number => bottomPanelTopMm(c) + c.bottomPanel.heightMm - c.tail.centreFromBottomMm - c.tail.widthMm / 2;
/** The top of top-panel text row `row` (0 gross, 1 net, 2 item code), from the top of the panel. */
export const topRowTopMm = (c: TagConfig, row: number): number => c.topText.firstRowTopMm + row * c.topText.rowPitchMm;
/** The logo's box on the bottom panel, from the bottom panel's top left corner. */
export const logoBoxMm = (c: TagConfig): BoxMm => ({
  leftMm: c.bottomPanel.widthMm - c.logo.rightMm - c.logo.widthMm,
  topMm: c.bottomPanel.heightMm - c.logo.bottomMm - c.logo.heightMm,
  widthMm: c.logo.widthMm,
  heightMm: c.logo.heightMm,
});
/** Where the bottom panel's right column starts, from the panel's left edge. */
export const rightColumnLeftMm = (c: TagConfig): number => (c.bottomPanel.widthMm * c.stones.rightColumnPct) / 100;
/** The room of each bottom-panel column: the left column up to the right one, the right column to the panel edge. */
export const columnWidthMm = (c: TagConfig, column: 'left' | 'right'): number =>
  column === 'left' ? rightColumnLeftMm(c) - c.stones.leftMm : c.bottomPanel.widthMm - rightColumnLeftMm(c);
/** One bottom-panel cell's box: the column's left edge, the row's top, the column's width and the row pitch. */
export const stoneCellBoxMm = (c: TagConfig, column: 'left' | 'right', row: number): BoxMm => ({
  leftMm: column === 'left' ? c.stones.leftMm : rightColumnLeftMm(c),
  topMm: c.stones.firstRowTopMm + row * c.stones.rowPitchMm,
  widthMm: columnWidthMm(c, column),
  heightMm: c.stones.rowPitchMm,
});
/** The rows of the longer fixed column. */
const stoneRows = (c: TagConfig): number =>
  Math.max(c.stoneFields.filter((f) => f.column === 'left').length, c.stoneFields.filter((f) => f.column === 'right').length);
/**
 * Where the extra cells (printed only when not zero) go, in order: first the free rows of the shorter
 * column, then one more row below both columns, left then right. Two columns of fixed rows leave no
 * room for wrapping, so an extra has a fixed place and a test checks the config has a place for every one.
 */
export function extraSlots(c: TagConfig): { column: 'left' | 'right'; row: number }[] {
  const count = (column: 'left' | 'right') => c.stoneFields.filter((f) => f.column === column).length;
  const rows = stoneRows(c);
  const slots: { column: 'left' | 'right'; row: number }[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (const column of ['left', 'right'] as const) if (row >= count(column)) slots.push({ column, row });
  }
  slots.push({ column: 'left', row: rows }, { column: 'right', row: rows });
  return slots;
}
/** The bottom of the lowest row the bottom panel uses, from the panel's top: the fixed rows plus the extras row. */
export const stoneContentBottomMm = (c: TagConfig): number => c.stones.firstRowTopMm + (stoneRows(c) + 1) * c.stones.rowPitchMm;
/** The Arial advance of a character in em; any character not listed is counted at the widest, so a test errs high. */
const ARIAL_EM: Record<string, number> = {
  ' ': 0.278, '.': 0.278, ':': 0.278, '/': 0.278, '-': 0.333,
  A: 0.667, B: 0.667, C: 0.722, D: 0.722, E: 0.667, F: 0.611, G: 0.778, H: 0.722, I: 0.278, J: 0.5, K: 0.667, L: 0.556, M: 0.833,
  N: 0.722, O: 0.778, P: 0.667, Q: 0.778, R: 0.722, S: 0.667, T: 0.611, U: 0.722, V: 0.667, W: 0.944, X: 0.667, Y: 0.667, Z: 0.611,
  n: 0.556, t: 0.278, w: 0.722,
};
for (const d of '0123456789') ARIAL_EM[d] = 0.556;
/** Arial Bold advances where they differ from regular; digits, '.', ' ' and '/' are the same. */
const ARIAL_BOLD_EM: Record<string, number> = {
  ...ARIAL_EM,
  ':': 0.333, '-': 0.333,
  A: 0.722, B: 0.722, C: 0.722, D: 0.722, E: 0.667, F: 0.611, G: 0.778, H: 0.722, I: 0.278, J: 0.556, K: 0.722, L: 0.611, M: 0.833,
  N: 0.722, O: 0.778, P: 0.667, Q: 0.778, R: 0.722, S: 0.667, T: 0.611, U: 0.722, V: 0.667, W: 0.944, X: 0.667, Y: 0.667, Z: 0.611,
  n: 0.611, t: 0.333, w: 0.778,
};
/** Regular-weight Arial text width in millimetres, from the advance widths, so a test can bound a line without a browser. */
export const estimateTextWidthMm = (text: string, fontMm: number, fontWeight: 400 | 700 = 400): number =>
  [...text].reduce((sum, ch) => sum + ((fontWeight === 700 ? ARIAL_BOLD_EM : ARIAL_EM)[ch] ?? 0.944), 0) * fontMm;
/** Code 128 subset B modules for `chars` characters: start 11, 11 each, check 11, stop 13. */
export const code128Modules = (chars: number): number => 35 + 11 * chars;
/** Code 128 subset C modules for an even `digits` count: start 11, 11 per pair, check 11, stop 13. */
export const code128CModules = (digits: number): number => 35 + 11 * (digits / 2);
/** The width of a barcode of `modules` modules with the configured quiet zones, in millimetres. */
export const barcodeWidthMm = (c: TagConfig, modules: number): number => (modules + 2 * c.barcode.quietModules) * moduleMm(c);
/**
 * The most characters (subset B) or digits (subset C, an even count) that fit `widthMm` with the
 * quiet zones inside it, at `moduleDots` printer dots per narrow bar and `dpi` (default: the configured
 * ones). Never rounds up. 0 means not even one symbol fits.
 */
export function maxBarcodeLength(
  c: TagConfig,
  subset: 'B' | 'C',
  widthMm: number = c.barcode.widthMm,
  moduleDots: number = c.barcode.moduleDots,
  dpi: number = c.barcode.dpi,
): number {
  const module = (moduleDots * 25.4) / dpi;
  const barModules = Math.floor(widthMm / module + 1e-9) - 2 * c.barcode.quietModules;
  const symbols = Math.max(0, Math.floor((barModules - 35) / 11));
  return subset === 'B' ? symbols : symbols * 2;
}
