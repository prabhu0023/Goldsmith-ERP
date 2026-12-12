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
   * The paper the driver is set to, when it is wider than the label (a wide roll or liner). widthMm
   * null: the page is exactly as wide as the label. align: which edge of the paper the whole tag sits
   * against. The tag keeps its size; only its place on the page changes.
   */
  paper: { widthMm: number | null; align: 'left' | 'right' };
  fontMm: { weights: number; code: number; stones: number };
  /** The abbreviations printed before the top panel's gross and net weights. */
  weightLabels: { gross: string; net: string };
  /**
   * Which way the wording reads. Every text line is vertical: 'down' reads top to bottom (turned
   * clockwise), 'up' reads bottom to top (turned anticlockwise). The barcode and logo are not turned.
   */
  textDirection: 'down' | 'up';
  /**
   * The top panel's three vertical lines (gross, net, item code), side by side under the barcode. The
   * first starts `firstLeftMm` from the panel's left edge, each next one `pitchMm` further right. Each
   * line runs from `topMm` (from the panel's top) for `lengthMm`.
   */
  topText: { firstLeftMm: number; pitchMm: number; topMm: number; lengthMm: number };
  /**
   * The bottom panel's vertical lines, one stone cell each, side by side in `stoneFields` order: the left
   * fields, the right fields, then the extras. Same meaning as `topText`.
   */
  stones: { firstLeftMm: number; pitchMm: number; topMm: number; lengthMm: number };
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
    /** The distance from the top panel's right edge to the logo. */
    rightMm: number;
    /** The distance from the top panel's bottom edge to the logo. */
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
  // The label is 30 mm wide and 40 mm tall (the owner's stated size): two panels of 30 x 20 mm stacked
  // directly. The photo measured about 30 x 20 and 31 x 21 mm (+-1 mm); the sticker size wins.
  topPanel: { widthMm: 30, heightMm: 20 },
  bottomPanel: { widthMm: 30, heightMm: 20 },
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
  // The page is horizontal (40 wide x 30 tall) and the tag is turned onto it clockwise: the owner
  // confirmed this places the tag right. 270 turns it the other way, 0 sends an upright 30 x 40 page.
  rotation: 90,
  // The whole tag sits against the right edge of the paper. widthMm is the driver paper width: NOT KNOWN
  // yet. Set it to the roll width (for example 50); while it is null the page is the label's 30 mm.
  paper: { widthMm: null, align: 'right' },
  // VERTICAL WORDING (the owner's choice): every text line is turned to read vertically; the barcode and
  // logo stay as they are. A line can be only as long as the panel is tall, so the type is smaller than
  // the measured 2.4 mm cap height (3.35 mm em) of the old horizontal tag. All WORKING VALUES:
  // weights 1.75 mm (about 5 pt): "GW: 100000.000" is 13.2 mm, inside the 13.6 mm line under the barcode.
  // code 1.8 mm: "TAG-0526-0001" is 12.9 mm. stones 1.7 mm (about 4.8 pt): "WS/AD: 999.999" is 13.2 mm.
  fontMm: { weights: 1.75, code: 1.8, stones: 1.7 },
  weightLabels: { gross: 'GW', net: 'NW' },
  textDirection: 'down',
  // Three lines at the measured 3.6 mm pitch, from the barcode's left edge. They run from just under the
  // barcode (5.8 mm) to 0.6 mm above the panel's bottom edge, and end left of the logo.
  topText: { firstLeftMm: 2.5, pitchMm: 3.6, topMm: 5.8, lengthMm: 13.6 },
  // Twelve lines (8 always, 4 extras when not zero) at 2.2 mm pitch from the measured 2 mm left padding:
  // the last ends at 2 + 12 x 2.2 = 28.4 mm of the 30 mm panel. Each runs the panel's height less 0.6 mm
  // top and bottom.
  stones: { firstLeftMm: 2, pitchMm: 2.2, topMm: 0.6, lengthMm: 18.8 },
  weightDecimals: 3,
  zeroText: '.000',
  // Barcode box. Position MEASURED-FROM-PHOTO (2.5 mm from the top and left), height 3 mm measured.
  // The measured bars were about 18 mm wide, but an 8-digit Code 128 C code is 79 modules: 19.8 mm of bars
  // plus 2 x 2.5 mm of quiet zone is 24.8 mm at 0.25 mm per module. The box is therefore widened to 25 mm
  // (WORKING VALUE) and still ends 27.5 mm from the panel's left edge, inside the 30 mm panel.
  // DPI 203 is confirmed by the owner; a 2-dot module is 0.25 mm.
  barcode: { leftMm: 2.5, topMm: 2.5, widthMm: 25, heightMm: 3, dpi: 203, moduleDots: MIN_MODULE_DOTS, quietModules: 10 },
  itemCodeOf: (d) => d.tagNo,
  barcodeOf: (d) => {
    const digits = tagDigitsOnly(d.tagNo);
    return digits === null ? { value: d.tagNo, subset: 'B' } : { value: digits, subset: 'C' };
  },
  // Logo size MEASURED-FROM-PHOTO (about 4.5 x 6 mm, bottom right of the top panel); its distance from
  // the right and bottom edges is a WORKING VALUE. The bottom margin puts the logo's top at the end of
  // the net-weight row.
  logo: { imagePath: null, text: 'JD', widthMm: 4.5, heightMm: 6, fontMm: 3, rightMm: 1.5, bottomMm: 1 },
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
export const pageWidthMm = (c: TagConfig): number => Math.max(footprintWidthMm(c), c.paper.widthMm ?? 0);
/** How far the tag starts from the page's left edge: 0 against the left, the spare width against the right. */
export const labelOffsetMm = (c: TagConfig): number => (c.paper.align === 'right' ? pageWidthMm(c) - footprintWidthMm(c) : 0);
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
/** The box of top-panel line `i` (0 gross, 1 net, 2 item code): a narrow upright strip. */
export const topLineBoxMm = (c: TagConfig, i: number): BoxMm => ({
  leftMm: c.topText.firstLeftMm + i * c.topText.pitchMm,
  topMm: c.topText.topMm,
  widthMm: c.topText.pitchMm,
  heightMm: c.topText.lengthMm,
});
/** The logo's box on the top panel. */
export const logoBoxMm = (c: TagConfig): BoxMm => ({
  leftMm: c.topPanel.widthMm - c.logo.rightMm - c.logo.widthMm,
  topMm: c.topPanel.heightMm - c.logo.bottomMm - c.logo.heightMm,
  widthMm: c.logo.widthMm,
  heightMm: c.logo.heightMm,
});
/** The stone fields in the order their lines print, left to right: the left fields, the right fields, then the extras. */
export const stoneLineOrder = (c: TagConfig): readonly StoneField[] => [
  ...c.stoneFields.filter((f) => f.column === 'left'),
  ...c.stoneFields.filter((f) => f.column === 'right'),
  ...c.stoneFields.filter((f) => f.column === 'extra'),
];
/**
 * The box of bottom-panel line `i` (in `stoneLineOrder`). Every field has its own place, so an extra
 * that is zero leaves its strip blank and nothing else moves.
 */
export const stoneLineBoxMm = (c: TagConfig, i: number): BoxMm => ({
  leftMm: c.stones.firstLeftMm + i * c.stones.pitchMm,
  topMm: c.stones.topMm,
  widthMm: c.stones.pitchMm,
  heightMm: c.stones.lengthMm,
});
/** The Arial advance of a character in em; any character not listed is counted at the widest, so a test errs high. */
const ARIAL_EM: Record<string, number> = {
  ' ': 0.278, '.': 0.278, ':': 0.278, '/': 0.278, '-': 0.333,
  A: 0.667, B: 0.667, C: 0.722, D: 0.722, E: 0.667, F: 0.611, G: 0.778, H: 0.722, I: 0.278, J: 0.5, K: 0.667, L: 0.556, M: 0.833,
  N: 0.722, O: 0.778, P: 0.667, Q: 0.778, R: 0.722, S: 0.667, T: 0.611, U: 0.722, V: 0.667, W: 0.944, X: 0.667, Y: 0.667, Z: 0.611,
  n: 0.556, t: 0.278, w: 0.722,
};
for (const d of '0123456789') ARIAL_EM[d] = 0.556;
/** Regular-weight Arial text width in millimetres, from the advance widths, so a test can bound a line without a browser. */
export const estimateTextWidthMm = (text: string, fontMm: number): number =>
  [...text].reduce((sum, ch) => sum + (ARIAL_EM[ch] ?? 0.944), 0) * fontMm;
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
